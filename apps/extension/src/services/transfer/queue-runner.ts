/**
 * Bounded-concurrency runner for multiple independent jobs. Per
 * REQUIREMENTS.md FR-08/acceptance criterion 7: multiple files queue and
 * transfer, and one file's failure never stops or corrupts another's
 * result (acceptance criterion: "Multiple files report independent
 * results"). Mirrors the admit/complete semantics already tested in
 * `crates/transfer-engine/src/queue.rs`, kept in TypeScript for now — see
 * README "Phase 5" for the follow-up to move scheduling into Rust too.
 *
 * `run` must resolve even for a job-level failure (encode it in the
 * resolved result, as `runTransferJob` does) — a *rejected* promise here
 * stops the whole batch rather than isolating the one failing job.
 */
export async function runJobsWithConcurrencyLimit<TJob, TResult>(
  jobs: readonly TJob[],
  maxConcurrency: number,
  run: (job: TJob) => Promise<TResult>,
): Promise<TResult[]> {
  const results: TResult[] = new Array(jobs.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const index = nextIndex++;
      if (index >= jobs.length) return;
      results[index] = await run(jobs[index]);
    }
  }

  const workerCount = Math.max(1, Math.min(maxConcurrency, jobs.length));
  await Promise.all(Array.from({ length: workerCount }, worker));

  return results;
}
