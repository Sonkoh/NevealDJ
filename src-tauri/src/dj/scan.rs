use std::collections::HashMap;
use std::sync::{Arc, atomic::{AtomicBool, AtomicU64, Ordering}};
use tokio::sync::Mutex;

#[derive(Clone)]
pub struct ScanManager {
    inner: Arc<ScanManagerInner>,
}

struct ScanManagerInner {
    next_id: AtomicU64,
    jobs: Mutex<HashMap<u64, Arc<AtomicBool>>>,
}

impl ScanManager {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(ScanManagerInner {
                next_id: AtomicU64::new(1),
                jobs: Mutex::new(HashMap::new()),
            }),
        }
    }

    pub async fn start_job(&self) -> (u64, Arc<AtomicBool>) {
        let job_id = self.inner.next_id.fetch_add(1, Ordering::Relaxed);
        let cancel = Arc::new(AtomicBool::new(false));
        self.inner.jobs.lock().await.insert(job_id, cancel.clone());
        (job_id, cancel)
    }

    pub async fn cancel(&self, job_id: u64) -> bool {
        let jobs = self.inner.jobs.lock().await;
        if let Some(flag) = jobs.get(&job_id) {
            flag.store(true, Ordering::Relaxed);
            true
        } else {
            false
        }
    }

    pub async fn finish(&self, job_id: u64) {
        self.inner.jobs.lock().await.remove(&job_id);
    }
}
