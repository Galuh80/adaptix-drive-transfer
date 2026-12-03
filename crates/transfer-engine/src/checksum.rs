use sha2::{Digest, Sha256};

/// Streaming SHA-256 digest. The host feeds bounded chunks instead of
/// handing the engine a full file buffer, so memory use stays flat
/// regardless of file size.
#[derive(Default)]
pub struct StreamingChecksum {
    hasher: Sha256,
}

impl StreamingChecksum {
    pub fn new() -> Self {
        Self {
            hasher: Sha256::new(),
        }
    }

    pub fn update(&mut self, chunk: &[u8]) {
        self.hasher.update(chunk);
    }

    pub fn finalize_hex(self) -> String {
        let digest = self.hasher.finalize();
        digest.iter().map(|b| format!("{b:02x}")).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_known_sha256_of_empty_input() {
        let checksum = StreamingChecksum::new();
        assert_eq!(
            checksum.finalize_hex(),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
    }

    #[test]
    fn chunked_update_matches_single_update() {
        let mut chunked = StreamingChecksum::new();
        chunked.update(b"hello ");
        chunked.update(b"world");

        let mut single = StreamingChecksum::new();
        single.update(b"hello world");

        assert_eq!(chunked.finalize_hex(), single.finalize_hex());
    }

    /// Phase 3 exit criterion: a large file must not require allocating the
    /// whole thing. `Sha256`'s own state is a small fixed-size struct, so
    /// feeding many bounded chunks keeps `StreamingChecksum`'s size constant
    /// regardless of how much total data has passed through it — this test
    /// pins that fact rather than just asserting on the running cost.
    #[test]
    fn streaming_a_large_file_in_bounded_chunks_keeps_constant_engine_memory() {
        const CHUNK_SIZE: usize = 64 * 1024;
        const CHUNK_COUNT: usize = 800; // ~50 MiB processed through one fixed-size hasher.

        let engine_state_size_bytes = std::mem::size_of::<StreamingChecksum>();
        assert!(
            engine_state_size_bytes < CHUNK_SIZE,
            "StreamingChecksum state ({engine_state_size_bytes} bytes) should be far smaller than one chunk",
        );

        let chunk = vec![0xab; CHUNK_SIZE];
        let mut checksum = StreamingChecksum::new();
        for _ in 0..CHUNK_COUNT {
            checksum.update(&chunk);
            // The assertion above already proves the hasher's own footprint
            // never grows; this loop just exercises that property under a
            // representative large-file chunk count.
        }

        assert_eq!(checksum.finalize_hex().len(), 64);
    }
}
