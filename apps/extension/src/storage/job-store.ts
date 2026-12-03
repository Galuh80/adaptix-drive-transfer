import type { TransferJob } from "@adaptix/shared-types";

/**
 * Durable job persistence per TECHNICAL_SPEC.md §10 / ARCHITECTURE.md §8:
 * IndexedDB for transfer jobs, checkpoints, and recovery state. No raw
 * file content is ever stored here.
 *
 * `resumableUploadUrl` is a Google Drive upload *capability* — holding it
 * is equivalent to holding upload access to that specific session. Per
 * TECHNICAL_SPEC.md §10 it's treated as sensitive: it is never sent to the
 * UI (see `message-router.ts`'s `toRecoverableJobSummary`) and never
 * logged. It is not an OAuth token and does not grant account-wide access,
 * but it's still capability-bearing, so the same discipline applies.
 */
export interface PersistedTransferJob extends TransferJob {
  createdAt: number;
  updatedAt: number;
  resumableUploadUrl?: string;
}

const DB_NAME = "adaptix-transfer";
const DB_VERSION = 1;
const JOBS_STORE = "transferJobs";

const TERMINAL_STATUSES: ReadonlySet<PersistedTransferJob["status"]> = new Set([
  "completed",
  "copy_completed_source_retained",
  "destination_created_source_delete_failed",
  "failed",
  "cancelled",
]);

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(JOBS_STORE)) {
        db.createObjectStore(JOBS_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Failed to open IndexedDB"));
  });
}

function runInStore<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDatabase().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(JOBS_STORE, mode);
        const request = action(tx.objectStore(JOBS_STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
        tx.oncomplete = () => db.close();
      }),
  );
}

export async function saveJob(job: PersistedTransferJob): Promise<void> {
  await runInStore("readwrite", (store) => store.put(job));
}

export async function getJob(jobId: string): Promise<PersistedTransferJob | undefined> {
  return runInStore("readonly", (store) => store.get(jobId));
}

export async function listAllJobs(): Promise<PersistedTransferJob[]> {
  return runInStore("readonly", (store) => store.getAll());
}

/** Jobs left in a non-terminal status — the browser closed or the service worker was killed mid-transfer. */
export async function listNonTerminalJobs(): Promise<PersistedTransferJob[]> {
  const jobs = await listAllJobs();
  return jobs.filter((job) => !TERMINAL_STATUSES.has(job.status));
}

export async function deleteJob(jobId: string): Promise<void> {
  await runInStore("readwrite", (store) => store.delete(jobId));
}
