use crate::dj::deck::Deck;
use std::sync::Arc;

use super::mixer::Mixer;
use tokio::sync::RwLock;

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

    pub async fn mixer(&self) -> tokio::sync::RwLockReadGuard<'_, Mixer> {
        return self.mixer.read().await;
    }
}
