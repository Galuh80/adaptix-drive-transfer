use crate::errors::EngineError;
use crate::models::{TransferOperation, TransferStatus};

/// Validates whether a transition from `from` to `to` is allowed for the given operation.
///
/// Move safety is enforced here: `DeletingSource` is only reachable from `Verifying`,
/// and only for `TransferOperation::Move`, so the engine can never model a path that
/// deletes the source before the destination has been verified.
pub fn validate_transition(
    operation: TransferOperation,
    from: TransferStatus,
    to: TransferStatus,
) -> Result<(), EngineError> {
    use TransferStatus::*;

    let allowed = match (from, to) {
        (Pending, Preparing) => true,
        (Preparing, Downloading) => true,
        (Downloading, Uploading) => true,
        (Uploading, Verifying) => true,
        (Verifying, DeletingSource) => operation == TransferOperation::Move,
        (Verifying, Completed) => operation == TransferOperation::Copy,
        (DeletingSource, Completed) => operation == TransferOperation::Move,
        (DeletingSource, DestinationCreatedSourceDeleteFailed) => {
            operation == TransferOperation::Move
        }
        (_, RetryWait) => is_active(from),
        (RetryWait, Downloading) | (RetryWait, Uploading) | (RetryWait, Verifying) => true,
        (_, Paused) => is_active(from),
        (Paused, _) => to == from,
        (_, Cancelled) => is_active(from) || from == Pending || from == RetryWait,
        (_, Interrupted) => is_active(from),
        (_, Failed) => is_active(from),
        _ => false,
    };

    if allowed {
        Ok(())
    } else {
        Err(EngineError::InvalidTransition)
    }
}

fn is_active(status: TransferStatus) -> bool {
    use TransferStatus::*;
    matches!(
        status,
        Pending | Preparing | Downloading | Uploading | Verifying | DeletingSource | RetryWait
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::TransferOperation::{Copy, Move};
    use crate::models::TransferStatus::*;

    #[test]
    fn copy_cannot_reach_deleting_source() {
        assert!(validate_transition(Copy, Verifying, DeletingSource).is_err());
    }

    #[test]
    fn move_must_verify_before_deleting_source() {
        assert!(validate_transition(Move, Verifying, DeletingSource).is_ok());
        assert!(validate_transition(Move, Uploading, DeletingSource).is_err());
    }

    #[test]
    fn delete_failure_is_a_valid_partial_outcome() {
        assert!(
            validate_transition(Move, DeletingSource, DestinationCreatedSourceDeleteFailed).is_ok()
        );
    }

    #[test]
    fn cancel_is_rejected_once_terminal() {
        assert!(validate_transition(Copy, Completed, Cancelled).is_err());
    }
}
