use std::sync::Arc;

use super::audio_engine::AudioEngine;
use super::deck_modes::load_deck_modes;
use super::mixer::Mixer;
use tokio::sync::{RwLock, RwLockReadGuard, RwLockWriteGuard};

#[derive(Clone)]
pub struct WorkspaceHandler {
    mixer: Arc<RwLock<Mixer>>,
    audio_engine: Arc<AudioEngine>,
}

impl WorkspaceHandler {
    pub fn new() -> Self {
        let deck_ids = vec![5, 3, 1, 2, 4, 6];
        let mut mixer = Mixer::new(deck_ids.clone());

        for deck_id in deck_ids {
            let modes = load_deck_modes(deck_id);
            if let Some(deck) = mixer.get_deck_mut(deck_id) {
                deck.set_vinyl(modes.vinyl);
                deck.set_slip(modes.slip);
            }
        }

        Self {
            mixer: Arc::new(RwLock::new(mixer)),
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
