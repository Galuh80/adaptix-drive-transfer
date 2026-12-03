// Shared TypeScript types for the TS/WASM boundary, per TECHNICAL_SPEC.md
// §6-7. These mirror `crates/transfer-engine/src/models.rs` and
// `errors.rs` field-for-field (camelCase for TransferJob, snake_case for
// the TransferStatus/TransferOperation string values) — keep both sides in
// sync by hand since the WASM boundary has no shared codegen yet.

export type TransferOperation = "copy" | "move";

export type TransferStatus =
  | "pending"
  | "preparing"
  | "downloading"
  | "uploading"
  | "verifying"
  | "deleting_source"
  | "retry_wait"
  | "paused"
  | "completed"
  | "copy_completed_source_retained"
  | "destination_created_source_delete_failed"
  | "failed"
  | "cancelled"
  | "interrupted";

export interface TransferJob {
  id: string;
  operation: TransferOperation;
  sourceAccountSubject: string;
  destinationAccountSubject: string;
  sourceFileId: string;
  destinationFolderId: string;
  destinationFileId?: string;
  status: TransferStatus;
  bytesTransferred: number;
  totalBytes?: number;
  retryCount: number;
}

/** Shape of the error value `TransferEngineHandle` rejects with across the WASM boundary. */
export interface EngineErrorPayload {
  code: string;
  message: string;
}

export function isEngineErrorPayload(value: unknown): value is EngineErrorPayload {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as EngineErrorPayload).code === "string" &&
    typeof (value as EngineErrorPayload).message === "string"
  );
}
