/// Bounded exponential backoff with deterministic jitter input.
///
/// `jitter_unit` is a caller-supplied value in `[0, 1)` (sourced from the host's
/// RNG) so the engine itself stays deterministic and testable.
pub struct RetryPolicy {
    pub base_delay_ms: u64,
    pub max_delay_ms: u64,
    pub max_attempts: u32,
}

impl Default for RetryPolicy {
    fn default() -> Self {
        Self {
            base_delay_ms: 500,
            max_delay_ms: 30_000,
            max_attempts: 5,
        }
    }
}

impl RetryPolicy {
    pub fn should_retry(&self, attempt: u32) -> bool {
        attempt < self.max_attempts
    }

    pub fn delay_ms(&self, attempt: u32, jitter_unit: f64) -> u64 {
        let jitter_unit = jitter_unit.clamp(0.0, 1.0);
        let exponential = self.base_delay_ms.saturating_mul(1u64 << attempt.min(16));
        let bounded = exponential.min(self.max_delay_ms);
        let jittered = (bounded as f64) * (0.5 + jitter_unit * 0.5);
        jittered as u64
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stops_after_max_attempts() {
        let policy = RetryPolicy::default();
        assert!(policy.should_retry(0));
        assert!(!policy.should_retry(policy.max_attempts));
    }

    #[test]
    fn delay_never_exceeds_max() {
        let policy = RetryPolicy::default();
        for attempt in 0..20 {
            assert!(policy.delay_ms(attempt, 1.0) <= policy.max_delay_ms);
        }
    }

    #[test]
    fn delay_grows_with_attempt() {
        let policy = RetryPolicy::default();
        assert!(policy.delay_ms(0, 0.0) <= policy.delay_ms(3, 0.0));
    }
}
