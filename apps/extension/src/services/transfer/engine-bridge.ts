import init, { StreamingChecksumHandle, TransferEngineHandle } from "../../wasm/pkg/transfer_engine.js";
import wasmUrl from "../../wasm/pkg/transfer_engine_bg.wasm?url";
import { isEngineErrorPayload, type TransferJob, type TransferStatus } from "@adaptix/shared-types";

/**
 * Phase 3 TS/WASM bridge per IMPLEMENTATION_ROADMAP.md. The host
 * (TypeScript) owns `fetch`/streams/Chrome APIs; this module only ever
 * exchanges plain job records and status strings with the Rust engine —
 * never a raw access token, per ARCHITECTURE.md §3.7.
 */
export class EngineBridgeError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "EngineBridgeError";
  }
}

let initPromise: Promise<void> | null = null;

async function ensureWasmInitialized(): Promise<void> {
  initPromise ??= init(wasmUrl).then(() => undefined);
  return initPromise;
}

/**
 * Narrow contract transfer orchestration depends on (same pattern as
 * `DriveTransferClient`), so `transfer-coordinator.ts` can be tested
 * against a fake engine instead of a real compiled WASM module.
 */
export interface TransferEngine {
  ready(): Promise<void>;
  createJob(job: TransferJob): void;
  getJob(jobId: string): TransferJob | null;
  transition(jobId: string, to: TransferStatus): TransferStatus;
  reportProgress(jobId: string, bytesTransferred: number, totalBytes?: number): void;
}

/** Thin, typed wrapper over the generated `TransferEngineHandle` WASM class. */
export class TransferEngineBridge implements TransferEngine {
  private handle: TransferEngineHandle | null = null;

  async ready(): Promise<void> {
    await ensureWasmInitialized();
    this.handle ??= new TransferEngineHandle();
  }

  createJob(job: TransferJob): void {
    this.requireHandle().createJob(job);
  }

  getJob(jobId: string): TransferJob | null {
    const result: unknown = this.requireHandle().getJob(jobId);
    return (result as TransferJob | null) ?? null;
  }

  transition(jobId: string, to: TransferStatus): TransferStatus {
    try {
      return this.requireHandle().transition(jobId, to) as TransferStatus;
    } catch (error) {
      throw toEngineBridgeError(error);
    }
  }

  reportProgress(jobId: string, bytesTransferred: number, totalBytes?: number): void {
    try {
      this.requireHandle().reportProgress(jobId, bytesTransferred, totalBytes ?? null);
    } catch (error) {
      throw toEngineBridgeError(error);
    }
  }

  private requireHandle(): TransferEngineHandle {
    if (!this.handle) {
      throw new EngineBridgeError("INTERNAL_ERROR", "TransferEngineBridge.ready() must be awaited before use");
    }
    return this.handle;
  }
}

/**
 * Narrow contract for incremental hashing, mirroring `TransferEngine`
 * above. Lets upload/download code be tested without a real WASM module.
 */
export interface StreamingChecksum {
  update(chunk: Uint8Array<ArrayBuffer>): void;
  finalizeHex(): string;
}

/** Thin wrapper over the generated `StreamingChecksumHandle` WASM class. */
export class StreamingChecksumBridge implements StreamingChecksum {
  private readonly handle: StreamingChecksumHandle;

  private constructor(handle: StreamingChecksumHandle) {
    this.handle = handle;
  }

  static async create(): Promise<StreamingChecksumBridge> {
    await ensureWasmInitialized();
    return new StreamingChecksumBridge(new StreamingChecksumHandle());
  }

  update(chunk: Uint8Array<ArrayBuffer>): void {
    this.handle.update(chunk);
  }

  finalizeHex(): string {
    return this.handle.finalizeHex();
  }
}

function toEngineBridgeError(error: unknown): EngineBridgeError {
  if (isEngineErrorPayload(error)) {
    return new EngineBridgeError(error.code, error.message);
  }
  return new EngineBridgeError("INTERNAL_ERROR", error instanceof Error ? error.message : "Unknown engine error");
}
