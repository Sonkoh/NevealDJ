use std::sync::Arc;

use super::mixer::Mixer;
use tokio::sync::{RwLock, RwLockReadGuard, RwLockWriteGuard};

#[derive(Clone)]
pub struct WorkspaceHandler {
    mixer: Arc<RwLock<Mixer>>,
}

impl WorkspaceHandler {
    pub fn new() -> Self {
        Self {
            mixer: Arc::new(RwLock::new(Mixer::new(vec![5, 3, 1, 2, 4, 6]))),
        }
    }

    pub async fn mixer(&self) -> RwLockReadGuard<'_, Mixer> {
        self.mixer.read().await
    }

    pub async fn mixer_mut(&self) -> RwLockWriteGuard<'_, Mixer> {
        self.mixer.write().await
    }
}
