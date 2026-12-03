use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum EngineError {
    #[error("auth required")]
    AuthRequired,
    #[error("auth expired")]
    AuthExpired,
    #[error("account mismatch")]
    AccountMismatch,
    #[error("source not found")]
    SourceNotFound,
    #[error("source not downloadable")]
    SourceNotDownloadable,
    #[error("destination not writable")]
    DestinationNotWritable,
    #[error("quota exceeded")]
    QuotaExceeded,
    #[error("rate limited")]
    RateLimited,
    #[error("network error")]
    NetworkError,
    #[error("upload session expired")]
    UploadSessionExpired,
    #[error("export unsupported")]
    ExportUnsupported,
    #[error("export limit exceeded")]
    ExportLimitExceeded,
    #[error("verification failed")]
    VerificationFailed,
    #[error("source delete failed")]
    SourceDeleteFailed,
    #[error("user cancelled")]
    UserCancelled,
    #[error("invalid state transition")]
    InvalidTransition,
    #[error("internal error")]
    Internal,
}

impl EngineError {
    /// Matches the error-code strings in TECHNICAL_SPEC.md §9, so a caller
    /// on either side of the WASM boundary (or `DriveApiError` in
    /// TypeScript) can switch on the same vocabulary.
    pub fn code(&self) -> &'static str {
        match self {
            EngineError::AuthRequired => "AUTH_REQUIRED",
            EngineError::AuthExpired => "AUTH_EXPIRED",
            EngineError::AccountMismatch => "ACCOUNT_MISMATCH",
            EngineError::SourceNotFound => "SOURCE_NOT_FOUND",
            EngineError::SourceNotDownloadable => "SOURCE_NOT_DOWNLOADABLE",
            EngineError::DestinationNotWritable => "DESTINATION_NOT_WRITABLE",
            EngineError::QuotaExceeded => "QUOTA_EXCEEDED",
            EngineError::RateLimited => "RATE_LIMITED",
            EngineError::NetworkError => "NETWORK_ERROR",
            EngineError::UploadSessionExpired => "UPLOAD_SESSION_EXPIRED",
            EngineError::ExportUnsupported => "EXPORT_UNSUPPORTED",
            EngineError::ExportLimitExceeded => "EXPORT_LIMIT_EXCEEDED",
            EngineError::VerificationFailed => "VERIFICATION_FAILED",
            EngineError::SourceDeleteFailed => "SOURCE_DELETE_FAILED",
            EngineError::UserCancelled => "USER_CANCELLED",
            EngineError::InvalidTransition => "INVALID_TRANSITION",
            EngineError::Internal => "INTERNAL_ERROR",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_is_stable_for_invalid_transition() {
        assert_eq!(EngineError::InvalidTransition.code(), "INVALID_TRANSITION");
    }
}
