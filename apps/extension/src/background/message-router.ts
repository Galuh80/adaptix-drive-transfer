import { parseAdaptixMessage, type AdaptixMessage, type AdaptixResponse, type RecoverableJobSummary } from "../shared/messages";
import { GoogleDriveOAuthManager } from "../services/auth/oauth-manager";
import { AccountMismatchError, type AccountProfile, type AccountSlot } from "../services/auth/types";
import { GoogleDriveClient } from "../services/google-drive/drive-client";
import { DriveApiError } from "../services/google-drive/errors";
import { StreamingChecksumBridge, TransferEngineBridge } from "../services/transfer/engine-bridge";
import { runJobsWithConcurrencyLimit } from "../services/transfer/queue-runner";
import { runTransferJob, type JobPersistence, type TransferJobResult } from "../services/transfer/transfer-coordinator";
import { recoverInterruptedJobs, retryInterruptedJob, type JobRepository } from "../services/transfer/recovery";
import * as jobStoreModule from "../storage/job-store";
import type { PersistedTransferJob } from "../storage/job-store";

const oauthManager = new GoogleDriveOAuthManager();
const engine = new TransferEngineBridge();
const jobStore: JobRepository & JobPersistence = {
  save: jobStoreModule.saveJob,
  listNonTerminalJobs: jobStoreModule.listNonTerminalJobs,
  deleteJob: jobStoreModule.deleteJob,
};

/** Conservative default per NFR-04; not yet user-configurable. */
const MAX_CONCURRENT_TRANSFERS = 3;

/**
 * Set by `registerMessageRouter()`, not at module load — importing this
 * module (e.g. for `isAllowedSender` in tests) must not have side effects
 * like touching IndexedDB or loading WASM.
 */
let recoveryOnStartup: Promise<unknown> = Promise.resolve();

/**
 * Routes validated runtime messages per ARCHITECTURE.md §3.3 / §9.
 * Unknown or malformed messages are rejected rather than ignored, and
 * `chrome.identity`/`fetch` calls live here because this is the only
 * context where `chrome.identity` is available to the extension.
 */
export function registerMessageRouter(): void {
  // Interrupted jobs from a previous service worker instance are marked
  // `interrupted` (see `recovery.ts`) so the dashboard can offer the user
  // a retry instead of the job silently vanishing.
  recoveryOnStartup = recoverInterruptedJobs(engine, jobStore);

  chrome.runtime.onMessage.addListener((rawMessage, sender, sendResponse) => {
    const message = parseAdaptixMessage(rawMessage);
    if (!message) {
      sendResponse({ ok: false, type: "ERROR", code: "UNKNOWN_MESSAGE", message: "Unrecognized message" });
      return false;
    }

    if (!isAllowedSender(message.type, sender.url)) {
      sendResponse({ ok: false, type: "ERROR", code: "FORBIDDEN_SENDER", message: "Not permitted for this sender" });
      return false;
    }

    handleMessage(message)
      .then(sendResponse)
      .catch((error: unknown) => sendResponse(toErrorResponse(error)));

    return true;
  });
}

/**
 * PICKER_ACCESS_TOKEN_REQUESTED is the one message carrying a raw token
 * (see shared/messages.ts); restrict it to the dashboard page so the popup
 * and any content script can never receive one. Every other message type
 * is unrestricted.
 */
export function isAllowedSender(messageType: AdaptixMessage["type"], senderUrl: string | undefined): boolean {
  if (messageType !== "PICKER_ACCESS_TOKEN_REQUESTED") return true;
  return senderUrl?.endsWith("/dashboard.html") ?? false;
}

async function handleMessage(message: AdaptixMessage): Promise<AdaptixResponse> {
  switch (message.type) {
    case "ACCOUNT_STATUS_REQUESTED": {
      const [source, destination] = await Promise.all([
        oauthManager.getProfile("source"),
        oauthManager.getProfile("destination"),
      ]);
      const profiles: Record<AccountSlot, AccountProfile | null> = { source, destination };
      return { ok: true, type: "ACCOUNT_STATUS", profiles };
    }
    case "ACCOUNT_CONNECT_REQUESTED": {
      const profile = await oauthManager.connect(message.slot);
      return { ok: true, type: "ACCOUNT_CONNECTED", profile };
    }
    case "ACCOUNT_DISCONNECT_REQUESTED": {
      await oauthManager.disconnect(message.slot);
      return { ok: true, type: "ACCOUNT_DISCONNECTED", slot: message.slot };
    }
    case "TRANSFER_REQUESTED": {
      const [sourceProfile, destinationProfile] = await Promise.all([
        oauthManager.getProfile("source"),
        oauthManager.getProfile("destination"),
      ]);
      if (!sourceProfile || !destinationProfile) {
        return {
          ok: false,
          type: "ERROR",
          code: "AUTH_REQUIRED",
          message: "Connect both Source and Destination accounts before starting a transfer.",
        };
      }

      const sourceClient = new GoogleDriveClient("source", oauthManager);
      const destinationClient = new GoogleDriveClient("destination", oauthManager);

      const results = await runJobsWithConcurrencyLimit<string, TransferJobResult>(
        message.sourceFileIds,
        MAX_CONCURRENT_TRANSFERS,
        (sourceFileId) =>
          runTransferJob(
            {
              jobId: crypto.randomUUID(),
              operation: message.operation,
              sourceAccountSubject: sourceProfile.subject,
              destinationAccountSubject: destinationProfile.subject,
              sourceFileId,
              destinationFolderId: message.destinationFolderId,
            },
            {
              engine,
              sourceClient,
              destinationClient,
              createChecksum: () => StreamingChecksumBridge.create(),
              jobStore,
            },
          ),
      );

      return { ok: true, type: "TRANSFER_RESULTS", results };
    }
    case "PICKER_ACCESS_TOKEN_REQUESTED": {
      const accessToken = await oauthManager.getAccessToken(message.slot);
      return { ok: true, type: "PICKER_ACCESS_TOKEN", accessToken };
    }
    case "RECOVERABLE_JOBS_REQUESTED": {
      await recoveryOnStartup;
      const jobs = await jobStoreModule.listNonTerminalJobs();
      return { ok: true, type: "RECOVERABLE_JOBS", jobs: jobs.map(toRecoverableJobSummary) };
    }
    case "RETRY_JOB_REQUESTED": {
      await recoveryOnStartup;
      const job = await jobStoreModule.getJob(message.jobId);
      if (!job) {
        return { ok: false, type: "ERROR", code: "SOURCE_NOT_FOUND", message: "No recoverable job with that ID." };
      }
      const sourceClient = new GoogleDriveClient("source", oauthManager);
      const destinationClient = new GoogleDriveClient("destination", oauthManager);
      const result = await retryInterruptedJob(job, {
        engine,
        sourceClient,
        destinationClient,
        createChecksum: () => StreamingChecksumBridge.create(),
        jobStore,
      });
      return { ok: true, type: "RETRY_JOB_RESULT", result };
    }
  }
}

/** Strips the capability-bearing `resumableUploadUrl` before a job record ever reaches the UI. */
function toRecoverableJobSummary(job: PersistedTransferJob): RecoverableJobSummary {
  const { resumableUploadUrl: _resumableUploadUrl, ...summary } = job;
  return summary;
}

function toErrorResponse(error: unknown): AdaptixResponse {
  if (error instanceof AccountMismatchError) {
    return { ok: false, type: "ERROR", code: "ACCOUNT_MISMATCH", message: error.message };
  }
  if (error instanceof DriveApiError) {
    return { ok: false, type: "ERROR", code: error.code, message: error.message };
  }
  const message = error instanceof Error ? error.message : "Unknown error";
  return { ok: false, type: "ERROR", code: "INTERNAL_ERROR", message };
}
