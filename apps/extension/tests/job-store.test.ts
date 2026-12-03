import { beforeEach, describe, expect, it } from "vitest";
import { deleteJob, getJob, listNonTerminalJobs, saveJob, type PersistedTransferJob } from "../src/storage/job-store";

function job(overrides: Partial<PersistedTransferJob> = {}): PersistedTransferJob {
  return {
    id: "job-1",
    operation: "copy",
    sourceAccountSubject: "source-sub",
    destinationAccountSubject: "dest-sub",
    sourceFileId: "file-1",
    destinationFolderId: "folder-1",
    status: "uploading",
    bytesTransferred: 0,
    retryCount: 0,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe("job-store", () => {
  beforeEach(async () => {
    // fake-indexeddb persists across tests in the same run; start each
    // test from a clean slate instead of depending on test order.
    const existing = await listNonTerminalJobs();
    await Promise.all(existing.map((j) => deleteJob(j.id)));
  });

  it("round-trips a saved job", async () => {
    await saveJob(job());
    expect(await getJob("job-1")).toEqual(job());
  });

  it("returns undefined for a job that was never saved", async () => {
    expect(await getJob("missing")).toBeUndefined();
  });

  it("lists only non-terminal jobs", async () => {
    await saveJob(job({ id: "active", status: "uploading" }));
    await saveJob(job({ id: "done", status: "completed" }));
    await saveJob(job({ id: "partial", status: "destination_created_source_delete_failed" }));

    const nonTerminal = await listNonTerminalJobs();
    expect(nonTerminal.map((j) => j.id).sort()).toEqual(["active"]);
  });

  it("removes a job on delete", async () => {
    await saveJob(job());
    await deleteJob("job-1");
    expect(await getJob("job-1")).toBeUndefined();
  });

  it("overwrites a job with the same id", async () => {
    await saveJob(job({ status: "uploading" }));
    await saveJob(job({ status: "verifying" }));
    expect((await getJob("job-1"))?.status).toBe("verifying");
  });
});
