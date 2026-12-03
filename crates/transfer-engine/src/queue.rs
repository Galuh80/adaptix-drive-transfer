use std::collections::VecDeque;

/// Bounded-concurrency FIFO scheduling for queued job ids.
///
/// Owns only ordering and the active-slot count; it holds no job content,
/// so queue depth does not affect memory per job.
pub struct TransferQueue {
    max_concurrency: usize,
    pending: VecDeque<String>,
    active: Vec<String>,
}

impl TransferQueue {
    pub fn new(max_concurrency: usize) -> Self {
        Self {
            max_concurrency: max_concurrency.max(1),
            pending: VecDeque::new(),
            active: Vec::new(),
        }
    }

    pub fn enqueue(&mut self, job_id: String) {
        self.pending.push_back(job_id);
    }

    /// Promotes queued jobs into active slots up to the concurrency limit.
    pub fn admit(&mut self) -> Vec<String> {
        let mut admitted = Vec::new();
        while self.active.len() < self.max_concurrency {
            match self.pending.pop_front() {
                Some(job_id) => {
                    self.active.push(job_id.clone());
                    admitted.push(job_id);
                }
                None => break,
            }
        }
        admitted
    }

    pub fn complete(&mut self, job_id: &str) {
        self.active.retain(|id| id != job_id);
    }

    pub fn active_count(&self) -> usize {
        self.active.len()
    }

    pub fn pending_count(&self) -> usize {
        self.pending.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn admits_up_to_concurrency_limit() {
        let mut queue = TransferQueue::new(2);
        queue.enqueue("a".into());
        queue.enqueue("b".into());
        queue.enqueue("c".into());

        let admitted = queue.admit();
        assert_eq!(admitted, vec!["a".to_string(), "b".to_string()]);
        assert_eq!(queue.active_count(), 2);
        assert_eq!(queue.pending_count(), 1);
    }

    #[test]
    fn completing_a_job_frees_a_slot() {
        let mut queue = TransferQueue::new(1);
        queue.enqueue("a".into());
        queue.enqueue("b".into());
        queue.admit();

        queue.complete("a");
        let admitted = queue.admit();
        assert_eq!(admitted, vec!["b".to_string()]);
    }
}
