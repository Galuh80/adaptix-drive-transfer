import type { PersistedTransferJob } from "../../storage/job-store";
import type { JobPersistence, RunTransferJobDeps, TransferJobResult } from "./transfer-coordinator";
import { runTransferJob } from "./transfer-coordinator";
import type { TransferEngine } from "./engine-bridge";

export interface JobRepository extends JobPersistence {
  listNonTerminalJobs(): Promise<PersistedTransferJob[]>;
  deleteJob(jobId: string): Promise<void>;
}

/**
 * Runs once when the service worker starts. Per IMPLEMENTATION_ROADMAP.md
 * Phase 6 ("Jobs recover safely" / no-go fallback "require manual
 * restart"): any job the previous service worker instance never finished
 * is marked `interrupted` rather than silently resumed, because the
 * in-memory WASM engine that owned it is gone — there's nothing to resume
 * *into*. The dashboard surfaces these for the user to retry explicitly.
 */
export async function recoverInterruptedJobs(
  engine: TransferEngine,
  jobStore: JobRepository,
): Promise<PersistedTransferJob[]> {
  const stuckJobs = await jobStore.listNonTerminalJobs();
  const recovered: PersistedTransferJob[] = [];

  await engine.ready();
  for (const job of stuckJobs) {
    engine.createJob(job);
    try {
      engine.transition(job.id, "interrupted");
    } catch {
      continue; // Status wasn't actually active (e.g. already a terminal status we didn't classify); leave it alone.
    }
    const updated: PersistedTransferJob = { ...job, status: "interrupted", updatedAt: Date.now() };
    await jobStore.save(updated);
    recovered.push(updated);
  }
  return recovered;
}

/**
 * Retries an interrupted job. Before restarting from scratch, checks
 * whether its resumable upload session actually finished server-side
 * (NFR-03: never silently duplicate data on an ambiguous outcome) — if it
 * did, this verifies and finalizes using the existing destination file
 * instead of uploading a second copy.
 */
export async function retryInterruptedJob(
  job: PersistedTransferJob,
  deps: RunTransferJobDeps & { jobStore: JobRepository },
): Promise<TransferJobResult> {
  const { destinationClient, jobStore } = deps;

  if (job.resumableUploadUrl && job.totalBytes !== undefined) {
    const status = await destinationClient.queryResumableUploadStatus({
      uploadUrl: job.resumableUploadUrl,
      totalBytes: job.totalBytes,
    });
    if (status.state === "complete") {
      const verified = await destinationClient.verify(status.file.id, job.totalBytes);
      await jobStore.deleteJob(job.id);
      if (!verified) {
        return {
          jobId: job.id,
          sourceFileId: job.sourceFileId,
          outcome: { status: "failed", code: "VERIFICATION_FAILED", error: "Uploaded file did not match the source." },
        };
      }
      return {
        jobId: job.id,
        sourceFileId: job.sourceFileId,
        outcome: {
          status: "completed",
          destinationFileId: status.file.id,
          bytesTransferred: job.totalBytes,
          sha256: "",
        },
      };
    }
    // "in_progress" or "expired": the bytes already sent aren't worth
    // trying to preserve without the original content in memory — restart
    // cleanly with a fresh job/session rather than guess at partial state.
  }

  await jobStore.deleteJob(job.id);
  return runTransferJob(
    {
      jobId: crypto.randomUUID(),
      operation: job.operation,
      sourceAccountSubject: job.sourceAccountSubject,
      destinationAccountSubject: job.destinationAccountSubject,
      sourceFileId: job.sourceFileId,
      destinationFolderId: job.destinationFolderId,
    },
    deps,
  );
}
