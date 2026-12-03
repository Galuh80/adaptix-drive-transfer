import { useEffect, useState } from "react";
import type { AdaptixMessage, AdaptixResponse, RecoverableJobSummary } from "../shared/messages";

function sendMessage(message: AdaptixMessage): Promise<AdaptixResponse> {
  return chrome.runtime.sendMessage(message);
}

/**
 * Phase 6: jobs a previous service worker instance never finished (browser
 * restart, service worker suspension) land here as `interrupted` rather
 * than silently vanishing — see `services/transfer/recovery.ts`. Retrying
 * re-checks the Drive side first so an already-finished upload isn't
 * duplicated; this list and button are the surface for that.
 */
export function RecoverableJobs() {
  const [jobs, setJobs] = useState<RecoverableJobSummary[]>([]);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [log, setLog] = useState<Record<string, string>>({});

  useEffect(() => {
    sendMessage({ v: 1, type: "RECOVERABLE_JOBS_REQUESTED" }).then((response) => {
      if (response.ok && response.type === "RECOVERABLE_JOBS") setJobs(response.jobs);
    });
  }, []);

  async function retry(jobId: string) {
    setRetryingJobId(jobId);
    const response = await sendMessage({ v: 1, type: "RETRY_JOB_REQUESTED", jobId });
    if (response.ok && response.type === "RETRY_JOB_RESULT") {
      setLog((prev) => ({ ...prev, [jobId]: response.result.outcome.status }));
      setJobs((prev) => prev.filter((job) => job.id !== jobId));
    } else if (!response.ok) {
      setLog((prev) => ({ ...prev, [jobId]: `error: ${response.message}` }));
    }
    setRetryingJobId(null);
  }

  if (jobs.length === 0 && Object.keys(log).length === 0) return null;

  return (
    <section style={{ fontSize: 13 }}>
      <h2 style={{ fontSize: 14 }}>Interrupted jobs</h2>
      <ul>
        {jobs.map((job) => (
          <li key={job.id}>
            {job.sourceFileId} → {job.destinationFolderId} ({job.operation})
            <button
              style={{ marginLeft: 8 }}
              disabled={retryingJobId === job.id}
              onClick={() => retry(job.id)}
            >
              {retryingJobId === job.id ? "Retrying…" : "Retry"}
            </button>
            {log[job.id] && <span style={{ marginLeft: 8 }}>{log[job.id]}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
