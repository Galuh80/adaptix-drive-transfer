use std::collections::HashMap;

use crate::errors::EngineError;
use crate::models::{TransferJob, TransferStatus};
use crate::state::validate_transition;

/// Holds job records and enforces valid state transitions. Does not perform
/// network I/O, hashing, or scheduling decisions — those stay in their own
/// modules so this type is easy to reason about and test.
#[derive(Default)]
pub struct TransferEngine {
    jobs: HashMap<String, TransferJob>,
}

impl TransferEngine {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn create_job(&mut self, job: TransferJob) {
        self.jobs.insert(job.id.clone(), job);
    }

    pub fn get_job(&self, job_id: &str) -> Option<&TransferJob> {
        self.jobs.get(job_id)
    }

    pub fn transition(
        &mut self,
        job_id: &str,
        to: TransferStatus,
    ) -> Result<TransferStatus, EngineError> {
        let job = self.jobs.get_mut(job_id).ok_or(EngineError::Internal)?;
        validate_transition(job.operation, job.status, to)?;
        job.status = to;
        Ok(to)
    }

    pub fn report_progress(
        &mut self,
        job_id: &str,
        bytes_transferred: u64,
        total_bytes: Option<u64>,
    ) -> Result<(), EngineError> {
        let job = self.jobs.get_mut(job_id).ok_or(EngineError::Internal)?;
        job.bytes_transferred = bytes_transferred;
        if let Some(total) = total_bytes {
            job.total_bytes = Some(total);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::TransferOperation;

    fn sample_job(operation: TransferOperation) -> TransferJob {
        TransferJob {
            id: "job-1".into(),
            operation,
            source_account_subject: "source-sub".into(),
            destination_account_subject: "dest-sub".into(),
            source_file_id: "file-1".into(),
            destination_folder_id: "folder-1".into(),
            destination_file_id: None,
            status: TransferStatus::Pending,
            bytes_transferred: 0,
            total_bytes: None,
            retry_count: 0,
        }
    }

    #[test]
    fn move_cannot_skip_verification_before_delete() {
        let mut engine = TransferEngine::new();
        engine.create_job(sample_job(TransferOperation::Move));

        engine
            .transition("job-1", TransferStatus::Preparing)
            .unwrap();
        engine
            .transition("job-1", TransferStatus::Downloading)
            .unwrap();
        engine
            .transition("job-1", TransferStatus::Uploading)
            .unwrap();

        let result = engine.transition("job-1", TransferStatus::DeletingSource);
        assert_eq!(result, Err(EngineError::InvalidTransition));
    }

    #[test]
    fn move_can_delete_source_after_verification() {
        let mut engine = TransferEngine::new();
        engine.create_job(sample_job(TransferOperation::Move));

        engine
            .transition("job-1", TransferStatus::Preparing)
            .unwrap();
        engine
            .transition("job-1", TransferStatus::Downloading)
            .unwrap();
        engine
            .transition("job-1", TransferStatus::Uploading)
            .unwrap();
        engine
            .transition("job-1", TransferStatus::Verifying)
            .unwrap();

        let result = engine.transition("job-1", TransferStatus::DeletingSource);
        assert_eq!(result, Ok(TransferStatus::DeletingSource));
    }

    #[test]
    fn unknown_job_reports_internal_error() {
        let mut engine = TransferEngine::new();
        let result = engine.transition("missing", TransferStatus::Preparing);
        assert_eq!(result, Err(EngineError::Internal));
    }
}
