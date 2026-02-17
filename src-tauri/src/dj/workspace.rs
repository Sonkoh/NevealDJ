use std::sync::Arc;

use super::audio_engine::AudioEngine;
use super::mixer::Mixer;
use tokio::sync::{RwLock, RwLockReadGuard, RwLockWriteGuard};

#[derive(Clone)]
pub struct WorkspaceHandler {
    mixer: Arc<RwLock<Mixer>>,
    audio_engine: Arc<AudioEngine>,
}

impl WorkspaceHandler {
    pub fn new() -> Self {
        Self {
            mixer: Arc::new(RwLock::new(Mixer::new(vec![5, 3, 1, 2, 4, 6]))),
            audio_engine: Arc::new(AudioEngine::new()),
        }
    }

    pub async fn mixer(&self) -> RwLockReadGuard<'_, Mixer> {
        self.mixer.read().await
    }

    pub async fn mixer_mut(&self) -> RwLockWriteGuard<'_, Mixer> {
        self.mixer.write().await
    }

    pub fn audio_engine(&self) -> Arc<AudioEngine> {
        Arc::clone(&self.audio_engine)
    }
}
