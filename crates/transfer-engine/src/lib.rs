pub mod checksum;
pub mod chunk;
pub mod engine;
pub mod errors;
pub mod models;
pub mod queue;
pub mod retry;
pub mod state;

use errors::EngineError;
use models::{TransferJob, TransferStatus};
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct WasmEngineError {
    code: String,
    message: String,
}

fn to_js_error(code: &str, message: impl Into<String>) -> JsValue {
    let error = WasmEngineError {
        code: code.to_string(),
        message: message.into(),
    };
    serde_wasm_bindgen::to_value(&error).unwrap_or(JsValue::NULL)
}

fn engine_error_to_js(error: EngineError) -> JsValue {
    to_js_error(error.code(), error.to_string())
}

/// WASM-facing handle wrapping `engine::TransferEngine`. Kept separate from
/// the pure Rust type so the native `cargo test` suite in `engine.rs` never
/// has to deal with JS-specific types, per ARCHITECTURE.md §3.7.
#[wasm_bindgen]
#[derive(Default)]
pub struct TransferEngineHandle {
    inner: engine::TransferEngine,
}

#[wasm_bindgen]
impl TransferEngineHandle {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self::default()
    }

    /// `job` is a plain JS object matching the `TransferJob` TypeScript
    /// interface (camelCase fields) in TECHNICAL_SPEC.md §6.
    #[wasm_bindgen(js_name = createJob)]
    pub fn create_job(&mut self, job: JsValue) -> Result<(), JsValue> {
        let job: TransferJob = serde_wasm_bindgen::from_value(job).map_err(|error| {
            to_js_error("INTERNAL_ERROR", format!("Invalid TransferJob: {error}"))
        })?;
        self.inner.create_job(job);
        Ok(())
    }

    #[wasm_bindgen(js_name = getJob)]
    pub fn get_job(&self, job_id: &str) -> JsValue {
        match self.inner.get_job(job_id) {
            Some(job) => serde_wasm_bindgen::to_value(job).unwrap_or(JsValue::NULL),
            None => JsValue::NULL,
        }
    }

    /// `to` is the target status as its serialized string form (e.g.
    /// `"preparing"`, `"deleting_source"`). Rejects the transition — without
    /// mutating the job — if it is not valid for the job's operation and
    /// current status; this is the same `validate_transition` enforcement
    /// that `engine.rs`'s native tests exercise.
    pub fn transition(&mut self, job_id: &str, to: JsValue) -> Result<JsValue, JsValue> {
        let to: TransferStatus = serde_wasm_bindgen::from_value(to).map_err(|error| {
            to_js_error("INTERNAL_ERROR", format!("Invalid TransferStatus: {error}"))
        })?;
        let result = self
            .inner
            .transition(job_id, to)
            .map_err(engine_error_to_js)?;
        serde_wasm_bindgen::to_value(&result)
            .map_err(|error| to_js_error("INTERNAL_ERROR", error.to_string()))
    }

    #[wasm_bindgen(js_name = reportProgress)]
    pub fn report_progress(
        &mut self,
        job_id: &str,
        bytes_transferred: f64,
        total_bytes: Option<f64>,
    ) -> Result<(), JsValue> {
        self.inner
            .report_progress(
                job_id,
                bytes_transferred as u64,
                total_bytes.map(|bytes| bytes as u64),
            )
            .map_err(engine_error_to_js)
    }
}

/// Smoke-test export confirming the wasm32 target builds and the JS bridge
/// can call into this crate independent of any job state.
#[wasm_bindgen]
pub fn engine_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// WASM-facing handle wrapping `checksum::StreamingChecksum`, so the
/// TypeScript host can compute a real streaming SHA-256 (FR-09) chunk by
/// chunk as data moves through it, instead of hashing a full in-memory
/// buffer in one call.
#[wasm_bindgen]
pub struct StreamingChecksumHandle {
    inner: Option<checksum::StreamingChecksum>,
}

#[wasm_bindgen]
impl StreamingChecksumHandle {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            inner: Some(checksum::StreamingChecksum::new()),
        }
    }

    pub fn update(&mut self, chunk: &[u8]) {
        if let Some(checksum) = self.inner.as_mut() {
            checksum.update(chunk);
        }
    }

    /// Consumes the handle's internal state. Calling `update` or
    /// `finalizeHex` again afterwards is a no-op / empty-hash result rather
    /// than a panic, since WASM has no borrow checker protecting JS callers
    /// from calling a method twice.
    #[wasm_bindgen(js_name = finalizeHex)]
    pub fn finalize_hex(&mut self) -> String {
        match self.inner.take() {
            Some(checksum) => checksum.finalize_hex(),
            None => checksum::StreamingChecksum::new().finalize_hex(),
        }
    }
}

impl Default for StreamingChecksumHandle {
    fn default() -> Self {
        Self::new()
    }
}
