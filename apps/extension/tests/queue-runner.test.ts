import { describe, expect, it } from "vitest";
import { runJobsWithConcurrencyLimit } from "../src/services/transfer/queue-runner";

describe("runJobsWithConcurrencyLimit", () => {
  it("runs every job and returns results in the original order", async () => {
    const results = await runJobsWithConcurrencyLimit([1, 2, 3, 4], 2, async (job) => job * 10);
    expect(results).toEqual([10, 20, 30, 40]);
  });

  it("never runs more than maxConcurrency jobs at the same time", async () => {
    let active = 0;
    let observedMax = 0;

    await runJobsWithConcurrencyLimit(Array.from({ length: 6 }, (_, i) => i), 2, async (job) => {
      active++;
      observedMax = Math.max(observedMax, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      return job;
    });

    expect(observedMax).toBeLessThanOrEqual(2);
  });

  it("one job's independently-encoded failure does not affect another job's result", async () => {
    const results = await runJobsWithConcurrencyLimit(["a", "b", "c"], 3, async (job) =>
      job === "b" ? { ok: false, job } : { ok: true, job },
    );

    expect(results).toEqual([
      { ok: true, job: "a" },
      { ok: false, job: "b" },
      { ok: true, job: "c" },
    ]);
  });

  it("handles an empty job list", async () => {
    const results = await runJobsWithConcurrencyLimit<number, number>([], 3, async (job) => job);
    expect(results).toEqual([]);
  });
});
