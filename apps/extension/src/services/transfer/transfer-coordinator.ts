import type { TransferOperation } from "@adaptix/shared-types";
import {
  RESUMABLE_CHUNK_SIZE_BYTES,
  type DriveTransferClient,
  type ResumableUploadSession,
} from "../google-drive/drive-client";
import { DriveApiError } from "../google-drive/errors";
import type { DriveFileMetadata } from "../google-drive/types";
import { isWorkspaceNativeFile } from "../google-drive/types";
import type { PersistedTransferJob } from "../../storage/job-store";
import type { StreamingChecksum, TransferEngine } from "./engine-bridge";

/**
 * Narrow persistence contract (ARCHITECTURE.md §8 / TECHNICAL_SPEC.md
 * §10), separate from the real IndexedDB-backed `storage/job-store.ts` so
 * this file stays testable without IndexedDB. `recovery.ts` is the only
 * caller that needs the full repository (list/delete); the coordinator
 * only ever needs to persist.
 */
export interface JobPersistence {
  save(job: PersistedTransferJob): Promise<void>;
}

export interface TransferJobInput {
  jobId: string;
  /**
   * `"move"` means the UI has already confirmed deletion of the source
   * after a verified copy (FR-06) — there is no separate runtime flag for
   * "move but don't delete"; that choice is "pick Copy instead."
   */
  operation: TransferOperation;
  sourceAccountSubject: string;
  destinationAccountSubject: string;
  sourceFileId: string;
  destinationFolderId: string;
}

export type TransferJobOutcome =
  | { status: "completed"; destinationFileId: string; bytesTransferred: number; sha256: string }
  | {
      status: "destination_created_source_delete_failed";
      destinationFileId: string;
      bytesTransferred: number;
      sha256: string;
      error: string;
    }
  | { status: "failed"; code: string; error: string };

export interface TransferJobResult {
  jobId: string;
  sourceFileId: string;
  outcome: TransferJobOutcome;
}

export interface RunTransferJobDeps {
  engine: TransferEngine;
  sourceClient: DriveTransferClient;
  destinationClient: DriveTransferClient;
  createChecksum: () => Promise<StreamingChecksum>;
  /** Overridable only in tests, to avoid real delays during retry backoff. */
  sleep?: (ms: number) => Promise<void>;
  /** Optional: when provided, job state is checkpointed after every transition. */
  jobStore?: JobPersistence;
}

const RETRYABLE_CODES = new Set(["NETWORK_ERROR", "RATE_LIMITED"]);
const MAX_ATTEMPTS = 3;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withRetry<T>(action: () => Promise<T>, sleep: (ms: number) => Promise<void>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await action();
    } catch (error) {
      const retryable = error instanceof DriveApiError && RETRYABLE_CODES.has(error.code);
      if (!retryable || attempt >= MAX_ATTEMPTS - 1) throw error;
      const backoffMs = Math.min(500 * 2 ** attempt, 5000) * (0.5 + Math.random() * 0.5);
      await sleep(backoffMs);
    }
  }
}

/**
 * Runs one Copy or Move job end to end through the real Rust/WASM state
 * machine (`deps.engine`) and the real Drive API client — the production
 * path replacing Phase 2's `copy-poc.ts`. The structural guarantee this
 * relies on: `sourceClient.delete` is only ever called after the engine
 * has accepted a `"verifying" -> "deleting_source"` transition, and that
 * transition is rejected by the compiled Rust engine itself for anything
 * other than a verified Move — see `state.rs`. There is no code path here
 * that can reach deletion without it.
 *
 * Known limitation (documented, not silently skipped): the source file is
 * still downloaded fully into memory before the chunked upload begins —
 * true end-to-end bounded-memory streaming (download chunk -> upload chunk
 * without buffering the whole file) is a follow-up, not yet done.
 */
export async function runTransferJob(input: TransferJobInput, deps: RunTransferJobDeps): Promise<TransferJobResult> {
  const { engine, sourceClient, destinationClient, createChecksum, jobStore } = deps;
  const sleep = deps.sleep ?? defaultSleep;
  const createdAt = Date.now();
  let resumableUploadUrl: string | undefined;

  async function checkpoint(): Promise<void> {
    if (!jobStore) return;
    const job = engine.getJob(input.jobId);
    if (!job) return;
    await jobStore.save({ ...job, createdAt, updatedAt: Date.now(), resumableUploadUrl });
  }

  await engine.ready();
  engine.createJob({
    id: input.jobId,
    operation: input.operation,
    sourceAccountSubject: input.sourceAccountSubject,
    destinationAccountSubject: input.destinationAccountSubject,
    sourceFileId: input.sourceFileId,
    destinationFolderId: input.destinationFolderId,
    status: "pending",
    bytesTransferred: 0,
    retryCount: 0,
  });
  await checkpoint();

  try {
    engine.transition(input.jobId, "preparing");
    await checkpoint();
    const metadata = await sourceClient.getMetadata(input.sourceFileId);
    if (isWorkspaceNativeFile(metadata.mimeType)) {
      throw new DriveApiError(
        "EXPORT_UNSUPPORTED",
        `"${metadata.name}" is a Google Workspace file; export-based transfer isn't implemented yet.`,
      );
    }
    await destinationClient.validateFolderAccess(input.destinationFolderId);

    engine.transition(input.jobId, "downloading");
    await checkpoint();
    const content = await withRetry(() => sourceClient.download(input.sourceFileId), sleep);
    const totalBytes = content.size;
    engine.reportProgress(input.jobId, 0, totalBytes);

    engine.transition(input.jobId, "uploading");
    const checksum = await createChecksum();
    const uploaded = await uploadWithChecksum(
      destinationClient,
      metadata,
      input.destinationFolderId,
      content,
      checksum,
      sleep,
      (uploadedBytes) => engine.reportProgress(input.jobId, uploadedBytes, totalBytes),
      (session) => {
        resumableUploadUrl = session.uploadUrl;
        void checkpoint();
      },
    );
    const sha256 = checksum.finalizeHex();

    engine.transition(input.jobId, "verifying");
    await checkpoint();
    const verified = await destinationClient.verify(uploaded.id, totalBytes);
    if (!verified) {
      engine.transition(input.jobId, "failed");
      await checkpoint();
      return {
        jobId: input.jobId,
        sourceFileId: input.sourceFileId,
        outcome: { status: "failed", code: "VERIFICATION_FAILED", error: "Uploaded file did not match the source." },
      };
    }

    if (input.operation === "copy") {
      engine.transition(input.jobId, "completed");
      await checkpoint();
      return {
        jobId: input.jobId,
        sourceFileId: input.sourceFileId,
        outcome: { status: "completed", destinationFileId: uploaded.id, bytesTransferred: totalBytes, sha256 },
      };
    }

    // Move: only reachable here because verification above succeeded, and
    // this transition is only legal for "move" from "verifying" — enforced
    // by the engine, not just by this file's control flow.
    engine.transition(input.jobId, "deleting_source");
    await checkpoint();
    try {
      await sourceClient.delete(input.sourceFileId);
    } catch (error) {
      engine.transition(input.jobId, "destination_created_source_delete_failed");
      await checkpoint();
      return {
        jobId: input.jobId,
        sourceFileId: input.sourceFileId,
        outcome: {
          status: "destination_created_source_delete_failed",
          destinationFileId: uploaded.id,
          bytesTransferred: totalBytes,
          sha256,
          error: error instanceof Error ? error.message : "Source deletion failed",
        },
      };
    }

    engine.transition(input.jobId, "completed");
    await checkpoint();
    return {
      jobId: input.jobId,
      sourceFileId: input.sourceFileId,
      outcome: { status: "completed", destinationFileId: uploaded.id, bytesTransferred: totalBytes, sha256 },
    };
  } catch (error) {
    try {
      engine.transition(input.jobId, "failed");
    } catch {
      // Already terminal, or the failure happened before any transition
      // could apply — either way there is nothing unsafe left to clean up.
    }
    await checkpoint();
    const code = error instanceof DriveApiError ? error.code : "INTERNAL_ERROR";
    const message = error instanceof Error ? error.message : "Unknown error";
    return { jobId: input.jobId, sourceFileId: input.sourceFileId, outcome: { status: "failed", code, error: message } };
  }
}

async function uploadWithChecksum(
  destinationClient: DriveTransferClient,
  metadata: DriveFileMetadata,
  destinationFolderId: string,
  content: Blob,
  checksum: StreamingChecksum,
  sleep: (ms: number) => Promise<void>,
  onProgress: (uploadedBytes: number) => void,
  onSessionStarted?: (session: ResumableUploadSession) => void,
): Promise<DriveFileMetadata> {
  const totalBytes = content.size;
  const buffer = new Uint8Array(await content.arrayBuffer());

  if (totalBytes === 0) {
    checksum.update(buffer);
    return destinationClient.uploadBinaryFile({
      name: metadata.name,
      mimeType: metadata.mimeType,
      parentFolderId: destinationFolderId,
      content,
    });
  }

  const session: ResumableUploadSession = await destinationClient.startResumableUpload({
    name: metadata.name,
    mimeType: metadata.mimeType,
    parentFolderId: destinationFolderId,
    totalBytes,
  });
  onSessionStarted?.(session);

  let offset = 0;
  while (offset < totalBytes) {
    const end = Math.min(offset + RESUMABLE_CHUNK_SIZE_BYTES, totalBytes);
    const chunk = buffer.subarray(offset, end);
    checksum.update(chunk);

    const result = await withRetry(
      () => destinationClient.uploadResumableChunk(session, chunk, offset, end - 1),
      sleep,
    );
    offset = end;
    onProgress(offset);
    if (result) return result;
  }

  throw new DriveApiError("INTERNAL_ERROR", "Resumable upload ended without Drive confirming the final chunk");
}
