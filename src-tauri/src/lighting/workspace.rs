use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::sync::{RwLock, RwLockReadGuard, RwLockWriteGuard};

use crate::lighting::channels::ChannelStore;

const LIGHTING_STATE_BROADCAST_INTERVAL_MS: u64 = 50;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LightingState {
    pub data: Value,
}

impl Default for LightingState {
    fn default() -> Self {
        Self { data: Value::Object(Default::default()) }
    }
}

#[derive(Clone)]
pub struct Controller {
    state: Arc<RwLock<LightingState>>,
    version: Arc<AtomicU64>,
    channels: Arc<RwLock<ChannelStore>>,
}

impl Controller {
    pub fn new() -> Self {
        Self {
            state: Arc::new(RwLock::new(LightingState::default())),
            version: Arc::new(AtomicU64::new(0)),
            channels: Arc::new(RwLock::new(ChannelStore::new())),
        }
    }

    pub async fn state(&self) -> RwLockReadGuard<'_, LightingState> {
        self.state.read().await
    }

    pub async fn state_mut(&self) -> RwLockWriteGuard<'_, LightingState> {
        self.state.write().await
    }

    pub async fn channels(&self) -> RwLockReadGuard<'_, ChannelStore> {
        self.channels.read().await
    }

    pub async fn channels_mut(&self) -> RwLockWriteGuard<'_, ChannelStore> {
        self.channels.write().await
    }

    pub fn bump_version(&self) {
        self.version.fetch_add(1, Ordering::SeqCst);
    }

    pub fn start_lighting_state_broadcast(&self, app: AppHandle) {
        let workspace = self.clone();

        std::thread::spawn(move || {
            let mut last_version = 0_u64;
            loop {
                std::thread::sleep(Duration::from_millis(
                    LIGHTING_STATE_BROADCAST_INTERVAL_MS,
                ));

                let version = workspace.version.load(Ordering::SeqCst);
                if version == last_version {
                    continue;
                }
                last_version = version;

                let snapshot = tauri::async_runtime::block_on(async {
                    let state = workspace.state().await;
                    state.clone()
                });

                let _ = app.emit("lighting_state_changed", &snapshot);
            }
        });
    }
}
