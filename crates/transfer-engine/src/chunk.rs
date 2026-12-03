/// Chunk-size policy for streaming transfers. The host (TypeScript) owns the
/// actual byte buffers; this type only decides sizing so the engine never
/// needs to hold a chunk itself.
pub struct ChunkPolicy {
    pub chunk_size_bytes: u64,
}

impl Default for ChunkPolicy {
    fn default() -> Self {
        // 8 MiB default, per TECHNICAL_SPEC §7.2; tune after benchmarking.
        Self {
            chunk_size_bytes: 8 * 1024 * 1024,
        }
    }
}

impl ChunkPolicy {
    /// Google Drive resumable upload requires non-final chunks to be aligned
    /// to 256 KiB.
    pub fn is_resumable_upload_aligned(&self) -> bool {
        self.chunk_size_bytes.is_multiple_of(256 * 1024)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_chunk_size_is_resumable_upload_aligned() {
        assert!(ChunkPolicy::default().is_resumable_upload_aligned());
    }
}
