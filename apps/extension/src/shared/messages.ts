/**
 * Versioned message contract between popup/dashboard and the background
 * service worker. Per ARCHITECTURE.md §9: every message has a versioned
 * type, is schema-validated, and unknown message types are rejected rather
 * than ignored.
 *
 * One deliberate, narrow exception to "never carries access tokens":
 * `PICKER_ACCESS_TOKEN_REQUESTED` exists only so the dashboard page can
 * drive Google Picker, which requires the raw token client-side (see
 * `services/google-drive/picker.ts`). It must never be sent to or handled
 * by the popup or content script, and the caller must not persist the
 * token it receives.
 */
import type { TransferJob, TransferOperation } from "@adaptix/shared-types";
import type { AccountProfile, AccountSlot } from "../services/auth/types";
import type { TransferJobResult } from "../services/transfer/transfer-coordinator";

/**
 * What the UI gets for a recoverable job — everything in `TransferJob`
 * except any upload-session capability, which `storage/job-store.ts`
 * documents as sensitive and never meant to reach a UI context.
 */
export type RecoverableJobSummary = TransferJob & { updatedAt: number };

export const MESSAGE_SCHEMA_VERSION = 1 as const;

const VALID_OPERATIONS: readonly TransferOperation[] = ["copy", "move"];
const MAX_FILES_PER_TRANSFER = 20;

export type AdaptixMessage =
  | { v: 1; type: "ACCOUNT_STATUS_REQUESTED" }
  | { v: 1; type: "ACCOUNT_CONNECT_REQUESTED"; slot: AccountSlot }
  | { v: 1; type: "ACCOUNT_DISCONNECT_REQUESTED"; slot: AccountSlot }
  | { v: 1; type: "PICKER_ACCESS_TOKEN_REQUESTED"; slot: AccountSlot }
  | {
      v: 1;
      type: "TRANSFER_REQUESTED";
      operation: TransferOperation;
      sourceFileIds: string[];
      destinationFolderId: string;
    }
  | { v: 1; type: "RECOVERABLE_JOBS_REQUESTED" }
  | { v: 1; type: "RETRY_JOB_REQUESTED"; jobId: string };

export type AdaptixResponse =
  | { ok: true; type: "ACCOUNT_STATUS"; profiles: Record<AccountSlot, AccountProfile | null> }
  | { ok: true; type: "ACCOUNT_CONNECTED"; profile: AccountProfile }
  | { ok: true; type: "ACCOUNT_DISCONNECTED"; slot: AccountSlot }
  | { ok: true; type: "PICKER_ACCESS_TOKEN"; accessToken: string }
  | { ok: true; type: "TRANSFER_RESULTS"; results: TransferJobResult[] }
  | { ok: true; type: "RECOVERABLE_JOBS"; jobs: RecoverableJobSummary[] }
  | { ok: true; type: "RETRY_JOB_RESULT"; result: TransferJobResult }
  | { ok: false; type: "ERROR"; code: string; message: string };

const VALID_SLOTS: readonly AccountSlot[] = ["source", "destination"];
const MAX_DRIVE_ID_LENGTH = 256;

// Drive file/folder IDs are untrusted input (NFR-02): bound their length and
// shape before they ever reach a URL built for the Drive API.
function isNonEmptyId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_DRIVE_ID_LENGTH;
}

/**
 * Narrows unknown input (e.g. from `chrome.runtime.onMessage`) into a
 * trusted `AdaptixMessage`. Returns `null` for anything that doesn't match
 * the current schema version and shape instead of throwing, so the message
 * router can fail closed.
 */
export function parseAdaptixMessage(input: unknown): AdaptixMessage | null {
  if (typeof input !== "object" || input === null) return null;
  const candidate = input as Record<string, unknown>;
  if (candidate.v !== MESSAGE_SCHEMA_VERSION) return null;

  switch (candidate.type) {
    case "ACCOUNT_STATUS_REQUESTED":
      return { v: 1, type: "ACCOUNT_STATUS_REQUESTED" };
    case "RECOVERABLE_JOBS_REQUESTED":
      return { v: 1, type: "RECOVERABLE_JOBS_REQUESTED" };
    case "RETRY_JOB_REQUESTED": {
      const { jobId } = candidate;
      if (!isNonEmptyId(jobId)) return null;
      return { v: 1, type: "RETRY_JOB_REQUESTED", jobId };
    }
    case "ACCOUNT_CONNECT_REQUESTED":
    case "ACCOUNT_DISCONNECT_REQUESTED":
    case "PICKER_ACCESS_TOKEN_REQUESTED":
      if (!VALID_SLOTS.includes(candidate.slot as AccountSlot)) return null;
      return {
        v: 1,
        type: candidate.type,
        slot: candidate.slot as AccountSlot,
      };
    case "TRANSFER_REQUESTED": {
      const { operation, sourceFileIds, destinationFolderId } = candidate;
      if (!VALID_OPERATIONS.includes(operation as TransferOperation)) return null;
      if (!isNonEmptyId(destinationFolderId)) return null;
      if (
        !Array.isArray(sourceFileIds) ||
        sourceFileIds.length === 0 ||
        sourceFileIds.length > MAX_FILES_PER_TRANSFER ||
        !sourceFileIds.every(isNonEmptyId)
      ) {
        return null;
      }
      return {
        v: 1,
        type: "TRANSFER_REQUESTED",
        operation: operation as TransferOperation,
        sourceFileIds,
        destinationFolderId,
      };
    }
    default:
      return null;
  }
}
