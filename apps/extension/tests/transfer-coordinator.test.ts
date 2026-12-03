import { describe, expect, it, vi } from "vitest";
import type { TransferJob, TransferStatus } from "@adaptix/shared-types";
import { runTransferJob } from "../src/services/transfer/transfer-coordinator";
import type { DriveTransferClient } from "../src/services/google-drive/drive-client";
import { DriveApiError } from "../src/services/google-drive/errors";
import type { DriveFileMetadata } from "../src/services/google-drive/types";
import type { StreamingChecksum, TransferEngine } from "../src/services/transfer/engine-bridge";

/**
 * Reproduces just enough of `crates/transfer-engine/src/state.rs`'s
 * validation to prove `transfer-coordinator.ts` genuinely respects engine
 * rejections rather than bypassing them — the state-machine rules
 * themselves are already proven correct by the 17 native `cargo test`
 * cases; this is about the TS caller's wiring, not re-deriving Rust.
 */
class FakeTransferEngine implements TransferEngine {
  private jobs = new Map<string, TransferJob>();

  async ready(): Promise<void> {}

  createJob(job: TransferJob): void {
    this.jobs.set(job.id, job);
  }

  getJob(jobId: string): TransferJob | null {
    return this.jobs.get(jobId) ?? null;
  }

  transition(jobId: string, to: TransferStatus): TransferStatus {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`unknown job ${jobId}`);

    if (to === "deleting_source" && (job.operation !== "move" || job.status !== "verifying")) {
      throw { code: "INVALID_TRANSITION", message: "invalid transition" };
    }
    if (to === "completed" && job.operation === "copy" && job.status !== "verifying") {
      throw { code: "INVALID_TRANSITION", message: "invalid transition" };
    }

    job.status = to;
    return to;
  }

  reportProgress(): void {}
}

function fakeChecksum(): StreamingChecksum {
  return { update: vi.fn(), finalizeHex: vi.fn().mockReturnValue("deadbeef") };
}

const METADATA: DriveFileMetadata = { id: "src-1", name: "report.pdf", mimeType: "application/pdf", size: "4" };
const CONTENT = new Blob(["abcd"]);
const UPLOADED: DriveFileMetadata = { id: "dst-1", name: "report.pdf", mimeType: "application/pdf", size: "4" };

function fakeDriveClient(overrides: Partial<DriveTransferClient> = {}): DriveTransferClient {
  return {
    getMetadata: vi.fn().mockResolvedValue(METADATA),
    validateFolderAccess: vi.fn().mockResolvedValue(undefined),
    download: vi.fn().mockResolvedValue(CONTENT),
    uploadBinaryFile: vi.fn().mockResolvedValue(UPLOADED),
    startResumableUpload: vi.fn().mockResolvedValue({ uploadUrl: "https://upload.example/session", totalBytes: 4 }),
    uploadResumableChunk: vi.fn().mockResolvedValue(UPLOADED),
    verify: vi.fn().mockResolvedValue(true),
    delete: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function baseInput() {
  return {
    jobId: "job-1",
    sourceAccountSubject: "source-sub",
    destinationAccountSubject: "dest-sub",
    sourceFileId: "src-1",
    destinationFolderId: "folder-1",
  };
}

describe("runTransferJob — copy", () => {
  it("completes without ever calling delete", async () => {
    const source = fakeDriveClient();
    const destination = fakeDriveClient();
    const engine = new FakeTransferEngine();

    const result = await runTransferJob(
      { ...baseInput(), operation: "copy" },
      { engine, sourceClient: source, destinationClient: destination, createChecksum: async () => fakeChecksum() },
    );

    expect(result.outcome).toEqual({
      status: "completed",
      destinationFileId: "dst-1",
      bytesTransferred: 4,
      sha256: "deadbeef",
    });
    expect(source.delete).not.toHaveBeenCalled();
  });

  it("rejects Google Workspace files without downloading them", async () => {
    const source = fakeDriveClient({
      getMetadata: vi.fn().mockResolvedValue({ ...METADATA, mimeType: "application/vnd.google-apps.document" }),
    });
    const destination = fakeDriveClient();
    const engine = new FakeTransferEngine();

    const result = await runTransferJob(
      { ...baseInput(), operation: "copy" },
      { engine, sourceClient: source, destinationClient: destination, createChecksum: async () => fakeChecksum() },
    );

    expect(result.outcome).toMatchObject({ status: "failed", code: "EXPORT_UNSUPPORTED" });
    expect(source.download).not.toHaveBeenCalled();
  });

  it("fails without deleting source when verification fails", async () => {
    const source = fakeDriveClient();
    const destination = fakeDriveClient({ verify: vi.fn().mockResolvedValue(false) });
    const engine = new FakeTransferEngine();

    const result = await runTransferJob(
      { ...baseInput(), operation: "copy" },
      { engine, sourceClient: source, destinationClient: destination, createChecksum: async () => fakeChecksum() },
    );

    expect(result.outcome).toMatchObject({ status: "failed", code: "VERIFICATION_FAILED" });
    expect(source.delete).not.toHaveBeenCalled();
  });

  it("never calls delete when upload fails", async () => {
    const source = fakeDriveClient();
    const destination = fakeDriveClient({
      startResumableUpload: vi.fn().mockRejectedValue(new DriveApiError("NETWORK_ERROR", "boom")),
    });
    const engine = new FakeTransferEngine();

    const result = await runTransferJob(
      { ...baseInput(), operation: "copy" },
      {
        engine,
        sourceClient: source,
        destinationClient: destination,
        createChecksum: async () => fakeChecksum(),
        sleep: async () => {},
      },
    );

    expect(result.outcome.status).toBe("failed");
    expect(source.delete).not.toHaveBeenCalled();
  });
});

describe("runTransferJob — move", () => {
  it("deletes the source only after a verified copy, then completes", async () => {
    const source = fakeDriveClient();
    const destination = fakeDriveClient();
    const engine = new FakeTransferEngine();

    const result = await runTransferJob(
      { ...baseInput(), operation: "move" },
      { engine, sourceClient: source, destinationClient: destination, createChecksum: async () => fakeChecksum() },
    );

    expect(result.outcome).toMatchObject({ status: "completed", destinationFileId: "dst-1" });
    expect(source.delete).toHaveBeenCalledWith("src-1");
    expect(engine.getJob("job-1")?.status).toBe("completed");
  });

  it("reports a partial outcome, keeping the destination copy, when source deletion fails", async () => {
    const source = fakeDriveClient({ delete: vi.fn().mockRejectedValue(new Error("permission denied")) });
    const destination = fakeDriveClient();
    const engine = new FakeTransferEngine();

    const result = await runTransferJob(
      { ...baseInput(), operation: "move" },
      { engine, sourceClient: source, destinationClient: destination, createChecksum: async () => fakeChecksum() },
    );

    expect(result.outcome).toMatchObject({
      status: "destination_created_source_delete_failed",
      destinationFileId: "dst-1",
    });
    expect(engine.getJob("job-1")?.status).toBe("destination_created_source_delete_failed");
  });

  it("never reaches delete when verification fails", async () => {
    const source = fakeDriveClient();
    const destination = fakeDriveClient({ verify: vi.fn().mockResolvedValue(false) });
    const engine = new FakeTransferEngine();

    const result = await runTransferJob(
      { ...baseInput(), operation: "move" },
      { engine, sourceClient: source, destinationClient: destination, createChecksum: async () => fakeChecksum() },
    );

    expect(result.outcome).toMatchObject({ status: "failed", code: "VERIFICATION_FAILED" });
    expect(source.delete).not.toHaveBeenCalled();
  });
});
