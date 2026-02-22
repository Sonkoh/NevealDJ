use std::sync::Arc;
use std::time::Duration;

use super::audio_engine::AudioEngine;
use super::deck_modes::load_deck_modes;
use super::mixer::Mixer;
use tokio::sync::{RwLock, RwLockReadGuard, RwLockWriteGuard};
use tauri::{AppHandle, Emitter};

const DECK_STATE_BROADCAST_INTERVAL_MS: u64 = 16;
const PLAYBACK_EMIT_EPSILON_SECONDS: f64 = 0.004;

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

    pub fn start_deck_state_broadcast(&self, app: AppHandle) {
        let workspace = self.clone();

        std::thread::spawn(move || {
            loop {
                std::thread::sleep(Duration::from_millis(DECK_STATE_BROADCAST_INTERVAL_MS));

                let deck_ids = tauri::async_runtime::block_on(async {
                    let mixer = workspace.mixer().await;
                    mixer.deck_ids()
                });

                let mut updates = Vec::new();

                for deck_id in deck_ids {
                    let playback_now = {
                        let audio_engine = workspace.audio_engine();
                        if !audio_engine.is_loaded(deck_id).unwrap_or(false) {
                            None
                        } else {
                            audio_engine.playback_deck(deck_id).ok()
                        }
                    };

                    let Some(playback_now) = playback_now else {
                        continue;
                    };

                    let next_snapshot = tauri::async_runtime::block_on(async {
                        let mut mixer = workspace.mixer_mut().await;
                        let Some(deck_state) = mixer.get_deck_mut(deck_id) else {
                            return None;
                        };

                        if deck_state.track().is_none() {
                            return None;
                        }

                        let prev_playback = deck_state.playback();
                        let changed =
                            (playback_now - prev_playback).abs() >= PLAYBACK_EMIT_EPSILON_SECONDS;

                        if changed {
                            deck_state.set_playback(playback_now);
                            Some(deck_state.clone())
                        } else {
                            None
                        }
                    });

                    if let Some(snapshot) = next_snapshot {
                        updates.push(snapshot);
                    }
                }

                for snapshot in updates {
                    let _ = app.emit("deck_state_changed", &snapshot);
                }
            }
        });
    }
}
