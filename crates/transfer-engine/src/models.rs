use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransferOperation {
    Copy,
    Move,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransferStatus {
    Pending,
    Preparing,
    Downloading,
    Uploading,
    Verifying,
    DeletingSource,
    RetryWait,
    Paused,
    Completed,
    CopyCompletedSourceRetained,
    DestinationCreatedSourceDeleteFailed,
    Failed,
    Cancelled,
    Interrupted,
}

/// `camelCase` on the wire so a JS caller gets the same shape as the
/// `TransferJob` TypeScript interface in TECHNICAL_SPEC.md §6, without a
/// manual field-by-field mapping at the WASM boundary.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferJob {
    pub id: String,
    pub operation: TransferOperation,
    pub source_account_subject: String,
    pub destination_account_subject: String,
    pub source_file_id: String,
    pub destination_folder_id: String,
    pub destination_file_id: Option<String>,
    pub status: TransferStatus,
    pub bytes_transferred: u64,
    pub total_bytes: Option<u64>,
    pub retry_count: u32,
}
