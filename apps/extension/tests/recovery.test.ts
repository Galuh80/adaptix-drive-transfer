import { describe, expect, it, vi } from "vitest";
import type { TransferJob, TransferStatus } from "@adaptix/shared-types";
import { recoverInterruptedJobs, retryInterruptedJob, type JobRepository } from "../src/services/transfer/recovery";
import type { PersistedTransferJob } from "../src/storage/job-store";
import type { DriveTransferClient } from "../src/services/google-drive/drive-client";
import type { DriveFileMetadata } from "../src/services/google-drive/types";
import type { StreamingChecksum, TransferEngine } from "../src/services/transfer/engine-bridge";

/** Permissive fake — these tests are about recovery orchestration, not the state-machine invariant (covered in transfer-coordinator.test.ts). */
class PermissiveFakeEngine implements TransferEngine {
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
    if (job) job.status = to;
    return to;
  }
  reportProgress(): void {}
}

function persistedJob(overrides: Partial<PersistedTransferJob> = {}): PersistedTransferJob {
  return {
    id: "job-1",
    operation: "copy",
    sourceAccountSubject: "source-sub",
    destinationAccountSubject: "dest-sub",
    sourceFileId: "file-1",
    destinationFolderId: "folder-1",
    status: "uploading",
    bytesTransferred: 2,
    totalBytes: 4,
    retryCount: 0,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function fakeJobRepository(initialJobs: PersistedTransferJob[] = []): JobRepository {
  const jobs = new Map(initialJobs.map((j) => [j.id, j]));
  return {
    save: vi.fn(async (j: PersistedTransferJob) => {
      jobs.set(j.id, j);
    }),
    listNonTerminalJobs: vi.fn(async () => [...jobs.values()]),
    deleteJob: vi.fn(async (id: string) => {
      jobs.delete(id);
    }),
  };
}

const METADATA: DriveFileMetadata = { id: "file-1", name: "report.pdf", mimeType: "application/pdf", size: "4" };
const CONTENT = new Blob(["abcd"]);
const UPLOADED: DriveFileMetadata = { id: "dst-1", name: "report.pdf", mimeType: "application/pdf", size: "4" };

function fakeChecksum(): StreamingChecksum {
  return { update: vi.fn(), finalizeHex: vi.fn().mockReturnValue("deadbeef") };
}

function fakeDriveClient(overrides: Partial<DriveTransferClient> = {}): DriveTransferClient {
  return {
    getMetadata: vi.fn().mockResolvedValue(METADATA),
    validateFolderAccess: vi.fn().mockResolvedValue(undefined),
    download: vi.fn().mockResolvedValue(CONTENT),
    uploadBinaryFile: vi.fn().mockResolvedValue(UPLOADED),
    startResumableUpload: vi.fn().mockResolvedValue({ uploadUrl: "https://upload.example/new-session", totalBytes: 4 }),
    uploadResumableChunk: vi.fn().mockResolvedValue(UPLOADED),
    queryResumableUploadStatus: vi.fn(),
    verify: vi.fn().mockResolvedValue(true),
    delete: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("recoverInterruptedJobs", () => {
  it("marks each non-terminal job interrupted and persists it", async () => {
    const stuck = persistedJob({ status: "uploading" });
    const jobStore = fakeJobRepository([stuck]);
    const engine = new PermissiveFakeEngine();

    const recovered = await recoverInterruptedJobs(engine, jobStore);

    expect(recovered).toHaveLength(1);
    expect(recovered[0].status).toBe("interrupted");
    expect(jobStore.save).toHaveBeenCalledWith(expect.objectContaining({ id: "job-1", status: "interrupted" }));
  });
});

describe("retryInterruptedJob", () => {
  it("finalizes using the existing file, without re-uploading, when the session already completed", async () => {
    const job = persistedJob({ resumableUploadUrl: "https://upload.example/session", totalBytes: 4 });
    const jobStore = fakeJobRepository([job]);
    const source = fakeDriveClient();
    const destination = fakeDriveClient({
      queryResumableUploadStatus: vi.fn().mockResolvedValue({ state: "complete", file: UPLOADED }),
      verify: vi.fn().mockResolvedValue(true),
    });
    const engine = new PermissiveFakeEngine();

    const result = await retryInterruptedJob(job, {
      engine,
      sourceClient: source,
      destinationClient: destination,
      createChecksum: async () => fakeChecksum(),
      jobStore,
    });

    expect(result.outcome).toMatchObject({ status: "completed", destinationFileId: "dst-1" });
    expect(source.download).not.toHaveBeenCalled();
    expect(destination.startResumableUpload).not.toHaveBeenCalled();
    expect(jobStore.deleteJob).toHaveBeenCalledWith("job-1");
  });

  it("restarts cleanly with a fresh job when the session has expired", async () => {
    const job = persistedJob({ resumableUploadUrl: "https://upload.example/session", totalBytes: 4 });
    const jobStore = fakeJobRepository([job]);
    const source = fakeDriveClient();
    const destination = fakeDriveClient({
      queryResumableUploadStatus: vi.fn().mockResolvedValue({ state: "expired" }),
    });
    const engine = new PermissiveFakeEngine();

    const result = await retryInterruptedJob(job, {
      engine,
      sourceClient: source,
      destinationClient: destination,
      createChecksum: async () => fakeChecksum(),
      jobStore,
    });

    expect(result.outcome).toMatchObject({ status: "completed", destinationFileId: "dst-1" });
    expect(source.download).toHaveBeenCalledWith("file-1");
    expect(destination.startResumableUpload).toHaveBeenCalled();
    expect(jobStore.deleteJob).toHaveBeenCalledWith("job-1");
  });

  it("restarts cleanly when there was never a resumable session (interrupted before upload)", async () => {
    const job = persistedJob({ status: "downloading", resumableUploadUrl: undefined, totalBytes: undefined });
    const jobStore = fakeJobRepository([job]);
    const source = fakeDriveClient();
    const destination = fakeDriveClient();
    const engine = new PermissiveFakeEngine();

    const result = await retryInterruptedJob(job, {
      engine,
      sourceClient: source,
      destinationClient: destination,
      createChecksum: async () => fakeChecksum(),
      jobStore,
    });

    expect(result.outcome.status).toBe("completed");
    expect(destination.queryResumableUploadStatus).not.toHaveBeenCalled();
  });
});
