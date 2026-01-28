use anyhow::Context;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::mpsc,
    thread,
    time::{Duration, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri::path::BaseDirectory;
use tauri_plugin_opener::OpenerExt;

use nevealdj_lighting_engine as lighting;
use nevealdj_sound_engine::{
    DjEngine, EngineState, HotCueMetadata, LightingAudioState, TrackMetadata, TrackMetadataUpdate,
    TrackWaveform, TrackWaveformBin,
};

const SUPPORTED_AUDIO_EXTENSIONS: [&str; 2] = [".mp3", ".wav"];
const METER_BROADCAST_INTERVAL_MS: u64 = 50;

#[derive(Serialize, Deserialize, Clone)]
struct MixerConfig {
    #[serde(rename = "visibleDeckCount")]
    visible_deck_count: u8,
}

#[derive(Serialize, Deserialize, Clone)]
struct LightingConfig {
    path: Option<String>,
    dir: Option<String>,
    #[serde(rename = "panelLayouts")]
    panel_layouts: Option<serde_json::Value>,
}

#[derive(Serialize, Deserialize, Clone)]
struct KeybindsConfig {
    lighting: HashMap<String, String>,
}

#[derive(Serialize, Deserialize, Clone)]
struct AppConfig {
    language: String,
    mixer: MixerConfig,
    lighting: LightingConfig,
    keybinds: KeybindsConfig,
}

#[derive(Deserialize)]
struct PartialMixerConfig {
    #[serde(rename = "visibleDeckCount")]
    visible_deck_count: Option<f64>,
}

#[derive(Deserialize)]
struct PartialLightingConfig {
    path: Option<String>,
    dir: Option<String>,
    #[serde(rename = "panelLayouts")]
    panel_layouts: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct PartialKeybindsConfig {
    lighting: Option<HashMap<String, String>>,
}

#[derive(Deserialize)]
struct PartialAppConfig {
    language: Option<String>,
    mixer: Option<PartialMixerConfig>,
    lighting: Option<PartialLightingConfig>,
    keybinds: Option<PartialKeybindsConfig>,
}

#[derive(Serialize)]
struct LocaleResponse {
    language: String,
    strings: serde_json::Value,
}

#[derive(Serialize, Clone)]
struct DirectoryEntry {
    name: String,
    path: String,
}

#[derive(Serialize, Clone)]
struct DirectoryFile {
    name: String,
    path: String,
    title: String,
    artist: Option<String>,
    bpm: Option<f64>,
    #[serde(rename = "durationSeconds")]
    duration_seconds: Option<f64>,
    #[serde(rename = "hotCues")]
    hot_cues: Vec<HotCueMetadata>,
    waveform: Option<TrackWaveform>,
}

#[derive(Serialize, Clone)]
struct DirectoryListResponse {
    path: String,
    parent: Option<String>,
    directories: Vec<DirectoryEntry>,
    files: Vec<DirectoryFile>,
}

#[derive(Clone)]
struct DirectoryCacheEntry {
    mtime: Option<u64>,
    data: DirectoryListResponse,
}

#[derive(Deserialize)]
struct DeckLoadPayload {
    #[serde(rename = "deckId")]
    deck_id: u8,
    #[serde(rename = "filePath")]
    file_path: String,
}

#[derive(Deserialize)]
struct DeckPositionPayload {
    #[serde(rename = "deckId")]
    deck_id: u8,
    #[serde(rename = "positionSeconds")]
    position_seconds: f64,
}

#[derive(Deserialize)]
struct DeckVolumePayload {
    #[serde(rename = "deckId")]
    deck_id: u8,
    volume: f64,
}

#[derive(Deserialize)]
struct DeckPitchPayload {
    #[serde(rename = "deckId")]
    deck_id: u8,
    #[serde(rename = "pitchPercent")]
    pitch_percent: f64,
}

#[derive(Deserialize)]
struct DeckEqPayload {
    #[serde(rename = "deckId")]
    deck_id: u8,
    #[serde(rename = "lowDb")]
    low_db: f64,
    #[serde(rename = "midDb")]
    mid_db: f64,
    #[serde(rename = "highDb")]
    high_db: f64,
}

#[derive(Deserialize)]
struct MetadataUpdatePayload {
    #[serde(rename = "filePath")]
    file_path: String,
    updates: Option<TrackMetadataUpdate>,
    metadata: Option<TrackMetadataUpdate>,
}

#[derive(Deserialize)]
struct LightingAddDevicePayload {
    path: Option<String>,
    device_type: Option<String>,
    #[serde(rename = "device_type_id", alias = "deviceTypeId")]
    device_type_id: Option<String>,
}

#[derive(Deserialize)]
struct LightingSetDeviceTypesPayload {
    path: Option<String>,
    #[serde(rename = "deviceTypes", alias = "device_types", default)]
    device_types: Vec<lighting::SceneDeviceType>,
}

#[derive(Deserialize)]
struct LightingSetDeviceFoldersPayload {
    path: Option<String>,
    #[serde(rename = "deviceFolders", alias = "device_folders", default)]
    device_folders: Vec<lighting::SceneDeviceFolder>,
}

#[derive(Deserialize)]
struct LightingSetTrussesPayload {
    path: Option<String>,
    #[serde(rename = "decorations", alias = "trusses", default)]
    trusses: Vec<lighting::TrussLayout>,
}

#[derive(Deserialize)]
struct LightingSetCuesPayload {
    path: Option<String>,
    #[serde(default)]
    cues: Vec<lighting::SceneCue>,
    #[serde(rename = "cueSmoothMs", alias = "cue_smooth_ms", alias = "cueSmooth")]
    cue_smooth_ms: Option<u32>,
}

#[derive(Deserialize)]
struct ErrorPayload {
    message: String,
    stack: Option<String>,
    extra: Option<serde_json::Value>,
}

enum EngineRequest {
    Ping(mpsc::Sender<EngineResponse>),
    GetDecks(mpsc::Sender<EngineResponse>),
    GetState(mpsc::Sender<EngineResponse>),
    GetDeck {
        deck_id: u8,
        respond_to: mpsc::Sender<EngineResponse>,
    },
    LoadDeck {
        deck_id: u8,
        file_path: String,
        respond_to: mpsc::Sender<EngineResponse>,
    },
    TogglePlayback {
        deck_id: u8,
        respond_to: mpsc::Sender<EngineResponse>,
    },
    ClearDeck {
        deck_id: u8,
        respond_to: mpsc::Sender<EngineResponse>,
    },
    SetDeckVolume {
        deck_id: u8,
        volume: f64,
        respond_to: mpsc::Sender<EngineResponse>,
    },
    SetDeckPosition {
        deck_id: u8,
        position_seconds: f64,
        respond_to: mpsc::Sender<EngineResponse>,
    },
    SetDeckPitch {
        deck_id: u8,
        pitch_percent: f64,
        respond_to: mpsc::Sender<EngineResponse>,
    },
    SetDeckEq {
        deck_id: u8,
        low_db: f64,
        mid_db: f64,
        high_db: f64,
        respond_to: mpsc::Sender<EngineResponse>,
    },
    LightingState {
        respond_to: mpsc::Sender<EngineResponse>,
    },
    LightingLoad {
        file_path: String,
        respond_to: mpsc::Sender<EngineResponse>,
    },
    LightingPlay {
        position_seconds: f64,
        respond_to: mpsc::Sender<EngineResponse>,
    },
    LightingPause {
        respond_to: mpsc::Sender<EngineResponse>,
    },
    LightingSeek {
        position_seconds: f64,
        respond_to: mpsc::Sender<EngineResponse>,
    },
    LightingSetRate {
        rate: f64,
        respond_to: mpsc::Sender<EngineResponse>,
    },
    LightingClear {
        respond_to: mpsc::Sender<EngineResponse>,
    },
}

enum EngineResponse {
    Ping(String),
    Decks(Vec<nevealdj_sound_engine::DeckState>),
    State(EngineState),
    Deck(Option<nevealdj_sound_engine::DeckState>),
    DeckState(nevealdj_sound_engine::DeckState),
    LightingState(LightingAudioState),
    Error(String),
}

#[derive(Clone)]
struct EngineHandle {
    sender: mpsc::Sender<EngineRequest>,
}

impl EngineHandle {
    fn request<F>(&self, build: F) -> Result<EngineResponse, String>
    where
        F: FnOnce(mpsc::Sender<EngineResponse>) -> EngineRequest,
    {
        let (tx, rx) = mpsc::channel();
        self.sender
            .send(build(tx))
            .map_err(|_| "engine offline".to_string())?;
        rx.recv().map_err(|_| "engine offline".to_string())
    }

    fn ping(&self) -> Result<String, String> {
        match self.request(EngineRequest::Ping)? {
            EngineResponse::Ping(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn get_decks(&self) -> Result<Vec<nevealdj_sound_engine::DeckState>, String> {
        match self.request(EngineRequest::GetDecks)? {
            EngineResponse::Decks(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn get_state(&self) -> Result<EngineState, String> {
        match self.request(EngineRequest::GetState)? {
            EngineResponse::State(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn get_deck(&self, deck_id: u8) -> Result<Option<nevealdj_sound_engine::DeckState>, String> {
        match self.request(|tx| EngineRequest::GetDeck { deck_id, respond_to: tx })? {
            EngineResponse::Deck(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn load_deck(&self, deck_id: u8, file_path: String) -> Result<Vec<nevealdj_sound_engine::DeckState>, String> {
        match self.request(|tx| EngineRequest::LoadDeck { deck_id, file_path, respond_to: tx })? {
            EngineResponse::Decks(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn toggle_playback(&self, deck_id: u8) -> Result<nevealdj_sound_engine::DeckState, String> {
        match self.request(|tx| EngineRequest::TogglePlayback { deck_id, respond_to: tx })? {
            EngineResponse::DeckState(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn clear_deck(&self, deck_id: u8) -> Result<nevealdj_sound_engine::DeckState, String> {
        match self.request(|tx| EngineRequest::ClearDeck { deck_id, respond_to: tx })? {
            EngineResponse::DeckState(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn set_deck_volume(&self, deck_id: u8, volume: f64) -> Result<nevealdj_sound_engine::DeckState, String> {
        match self.request(|tx| EngineRequest::SetDeckVolume { deck_id, volume, respond_to: tx })? {
            EngineResponse::DeckState(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn set_deck_position(
        &self,
        deck_id: u8,
        position_seconds: f64,
    ) -> Result<nevealdj_sound_engine::DeckState, String> {
        match self.request(|tx| EngineRequest::SetDeckPosition { deck_id, position_seconds, respond_to: tx })? {
            EngineResponse::DeckState(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn set_deck_pitch(
        &self,
        deck_id: u8,
        pitch_percent: f64,
    ) -> Result<nevealdj_sound_engine::DeckState, String> {
        match self.request(|tx| EngineRequest::SetDeckPitch { deck_id, pitch_percent, respond_to: tx })? {
            EngineResponse::DeckState(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn set_deck_eq(
        &self,
        deck_id: u8,
        low_db: f64,
        mid_db: f64,
        high_db: f64,
    ) -> Result<nevealdj_sound_engine::DeckState, String> {
        match self.request(|tx| EngineRequest::SetDeckEq { deck_id, low_db, mid_db, high_db, respond_to: tx })? {
            EngineResponse::DeckState(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn lighting_state(&self) -> Result<LightingAudioState, String> {
        match self.request(|tx| EngineRequest::LightingState { respond_to: tx })? {
            EngineResponse::LightingState(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn lighting_load(&self, file_path: String) -> Result<LightingAudioState, String> {
        match self.request(|tx| EngineRequest::LightingLoad { file_path, respond_to: tx })? {
            EngineResponse::LightingState(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn lighting_play(&self, position_seconds: f64) -> Result<LightingAudioState, String> {
        match self.request(|tx| EngineRequest::LightingPlay { position_seconds, respond_to: tx })? {
            EngineResponse::LightingState(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn lighting_pause(&self) -> Result<LightingAudioState, String> {
        match self.request(|tx| EngineRequest::LightingPause { respond_to: tx })? {
            EngineResponse::LightingState(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn lighting_seek(&self, position_seconds: f64) -> Result<LightingAudioState, String> {
        match self.request(|tx| EngineRequest::LightingSeek { position_seconds, respond_to: tx })? {
            EngineResponse::LightingState(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn lighting_set_rate(&self, rate: f64) -> Result<LightingAudioState, String> {
        match self.request(|tx| EngineRequest::LightingSetRate { rate, respond_to: tx })? {
            EngineResponse::LightingState(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }

    fn lighting_clear(&self) -> Result<LightingAudioState, String> {
        match self.request(|tx| EngineRequest::LightingClear { respond_to: tx })? {
            EngineResponse::LightingState(value) => Ok(value),
            EngineResponse::Error(err) => Err(err),
            _ => Err("unexpected engine response".to_string()),
        }
    }
}

fn start_engine_thread() -> EngineHandle {
    let (tx, rx) = mpsc::channel::<EngineRequest>();
    thread::spawn(move || {
        if let Err(err) = nevealdj_sound_engine::init() {
            eprintln!("[sound_engine] init failed: {}", err);
        }
        let mut engine = DjEngine::new();
        while let Ok(request) = rx.recv() {
            match request {
                EngineRequest::Ping(respond_to) => {
                    let _ = respond_to.send(EngineResponse::Ping(engine.ping()));
                }
                EngineRequest::GetDecks(respond_to) => {
                    let _ = respond_to.send(EngineResponse::Decks(engine.get_decks()));
                }
                EngineRequest::GetState(respond_to) => {
                    let _ = respond_to.send(EngineResponse::State(engine.get_state()));
                }
                EngineRequest::GetDeck { deck_id, respond_to } => {
                    let _ = respond_to.send(EngineResponse::Deck(engine.get_deck(deck_id)));
                }
                EngineRequest::LoadDeck {
                    deck_id,
                    file_path,
                    respond_to,
                } => {
                    let response = match engine.load_track(deck_id, file_path) {
                        Ok(()) => EngineResponse::Decks(engine.get_decks()),
                        Err(err) => EngineResponse::Error(err.to_string()),
                    };
                    let _ = respond_to.send(response);
                }
                EngineRequest::TogglePlayback { deck_id, respond_to } => {
                    let response = match engine.toggle_deck_playback(deck_id) {
                        Ok(state) => EngineResponse::DeckState(state),
                        Err(err) => EngineResponse::Error(err.to_string()),
                    };
                    let _ = respond_to.send(response);
                }
                EngineRequest::ClearDeck { deck_id, respond_to } => {
                    let response = match engine.clear_deck(deck_id) {
                        Ok(state) => EngineResponse::DeckState(state),
                        Err(err) => EngineResponse::Error(err.to_string()),
                    };
                    let _ = respond_to.send(response);
                }
                EngineRequest::SetDeckVolume {
                    deck_id,
                    volume,
                    respond_to,
                } => {
                    let response = match engine.set_deck_volume(deck_id, volume) {
                        Ok(state) => EngineResponse::DeckState(state),
                        Err(err) => EngineResponse::Error(err.to_string()),
                    };
                    let _ = respond_to.send(response);
                }
                EngineRequest::SetDeckPosition {
                    deck_id,
                    position_seconds,
                    respond_to,
                } => {
                    let response = match engine.set_deck_position(deck_id, position_seconds) {
                        Ok(state) => EngineResponse::DeckState(state),
                        Err(err) => EngineResponse::Error(err.to_string()),
                    };
                    let _ = respond_to.send(response);
                }
                EngineRequest::SetDeckPitch {
                    deck_id,
                    pitch_percent,
                    respond_to,
                } => {
                    let response = match engine.set_deck_pitch(deck_id, pitch_percent) {
                        Ok(state) => EngineResponse::DeckState(state),
                        Err(err) => EngineResponse::Error(err.to_string()),
                    };
                    let _ = respond_to.send(response);
                }
            EngineRequest::SetDeckEq {
                deck_id,
                low_db,
                mid_db,
                high_db,
                respond_to,
            } => {
                let response = match engine.set_deck_eq(deck_id, low_db, mid_db, high_db) {
                    Ok(state) => EngineResponse::DeckState(state),
                    Err(err) => EngineResponse::Error(err.to_string()),
                };
                let _ = respond_to.send(response);
            }
            EngineRequest::LightingState { respond_to } => {
                let _ = respond_to.send(EngineResponse::LightingState(engine.lighting_state()));
            }
            EngineRequest::LightingLoad { file_path, respond_to } => {
                let response = match engine.lighting_load(file_path) {
                    Ok(state) => EngineResponse::LightingState(state),
                    Err(err) => EngineResponse::Error(err.to_string()),
                };
                let _ = respond_to.send(response);
            }
            EngineRequest::LightingPlay { position_seconds, respond_to } => {
                let current = engine.lighting_state();
                let needs_seek = (current.position_seconds - position_seconds).abs() > 0.02;
                let response = match if needs_seek {
                    engine.lighting_seek(position_seconds).and_then(|_| engine.lighting_play())
                } else {
                    engine.lighting_play()
                } {
                    Ok(state) => EngineResponse::LightingState(state),
                    Err(err) => EngineResponse::Error(err.to_string()),
                };
                let _ = respond_to.send(response);
            }
            EngineRequest::LightingPause { respond_to } => {
                let _ = respond_to.send(EngineResponse::LightingState(engine.lighting_pause()));
            }
            EngineRequest::LightingSeek { position_seconds, respond_to } => {
                let response = match engine.lighting_seek(position_seconds) {
                    Ok(state) => EngineResponse::LightingState(state),
                    Err(err) => EngineResponse::Error(err.to_string()),
                };
                let _ = respond_to.send(response);
            }
            EngineRequest::LightingSetRate { rate, respond_to } => {
                let _ = respond_to.send(EngineResponse::LightingState(engine.lighting_set_rate(rate)));
            }
            EngineRequest::LightingClear { respond_to } => {
                let _ = respond_to.send(EngineResponse::LightingState(engine.lighting_clear()));
            }
        }
    }
    });
    EngineHandle { sender: tx }
}

struct AppState {
    engine: EngineHandle,
    deck_metadata: Mutex<HashMap<u8, Option<TrackMetadata>>>,
    directory_cache: Mutex<HashMap<String, DirectoryCacheEntry>>,
    pending_open_scene: Mutex<Option<String>>,
    config_path: PathBuf,
}

fn config_defaults() -> AppConfig {
    let mut lighting_keybinds = HashMap::new();
    lighting_keybinds.insert("cue-1".to_string(), "Digit1".to_string());
    lighting_keybinds.insert("cue-2".to_string(), "Digit2".to_string());
    lighting_keybinds.insert("cue-3".to_string(), "Digit3".to_string());
    lighting_keybinds.insert("cue-4".to_string(), "Digit4".to_string());
    lighting_keybinds.insert("cue-5".to_string(), "Digit5".to_string());
    lighting_keybinds.insert("cue-6".to_string(), "Digit6".to_string());
    lighting_keybinds.insert("cue-7".to_string(), "Digit7".to_string());
    lighting_keybinds.insert("cue-8".to_string(), "Digit8".to_string());
    lighting_keybinds.insert("cue-9".to_string(), "Digit9".to_string());
    lighting_keybinds.insert("reset".to_string(), "Digit0".to_string());
    AppConfig {
        language: "en".to_string(),
        mixer: MixerConfig {
            visible_deck_count: 2,
        },
        lighting: LightingConfig {
            path: None,
            dir: None,
            panel_layouts: None,
        },
        keybinds: KeybindsConfig {
            lighting: lighting_keybinds,
        },
    }
}

fn clamp_visible_decks(value: Option<f64>) -> u8 {
    let default_count = config_defaults().mixer.visible_deck_count;
    let parsed = value.unwrap_or(default_count as f64);
    if !parsed.is_finite() {
        return default_count;
    }
    let normalized = parsed.floor().max(1.0).min(6.0) as u8;
    normalized
}

fn normalize_config(mut config: AppConfig) -> AppConfig {
    if config.language.trim().is_empty() {
        config.language = config_defaults().language;
    }
    config.mixer.visible_deck_count =
        clamp_visible_decks(Some(config.mixer.visible_deck_count as f64));
    if let Some(path) = config.lighting.path.as_ref() {
        if path.trim().is_empty() {
            config.lighting.path = None;
        }
    }
    if let Some(dir) = config.lighting.dir.as_ref() {
        if dir.trim().is_empty() {
            config.lighting.dir = None;
        }
    }
    config.keybinds.lighting = config
        .keybinds
        .lighting
        .into_iter()
        .filter(|(key, value)| !key.trim().is_empty() && !value.trim().is_empty())
        .collect();
    config
}

fn persist_config(path: &Path, config: &AppConfig) {
    if let Some(parent) = path.parent() {
        if let Err(err) = fs::create_dir_all(parent) {
            eprintln!("[config] Failed to create config directory: {}", err);
            return;
        }
    }
    if let Err(err) = fs::write(path, serde_json::to_string_pretty(config).unwrap_or_default())
    {
        eprintln!("[config] Failed to write config: {}", err);
    }
}

fn load_config(path: &Path) -> AppConfig {
    let defaults = config_defaults();
    match fs::read_to_string(path) {
        Ok(raw) => match serde_json::from_str::<AppConfig>(&raw) {
            Ok(parsed) => {
                let normalized = normalize_config(parsed);
                persist_config(path, &normalized);
                normalized
            }
            Err(err) => {
                eprintln!("[config] Invalid config file: {}", err);
                persist_config(path, &defaults);
                defaults
            }
        },
        Err(err) => {
            eprintln!(
                "[config] Using default configuration, file unavailable: {}",
                err
            );
            persist_config(path, &defaults);
            defaults
        }
    }
}

fn merge_config(current: AppConfig, partial: PartialAppConfig) -> AppConfig {
    let mut next = current;
    if let Some(language) = partial.language {
        if !language.trim().is_empty() {
            next.language = language;
        }
    }
    if let Some(mixer) = partial.mixer {
        next.mixer.visible_deck_count = clamp_visible_decks(mixer.visible_deck_count);
    }
    if let Some(lighting) = partial.lighting {
        if let Some(path) = lighting.path {
            next.lighting.path = if path.trim().is_empty() { None } else { Some(path) };
        }
        if let Some(dir) = lighting.dir {
            next.lighting.dir = if dir.trim().is_empty() { None } else { Some(dir) };
        }
        if lighting.panel_layouts.is_some() {
            next.lighting.panel_layouts = lighting.panel_layouts;
        }
    }
    if let Some(keybinds) = partial.keybinds {
        if let Some(lighting) = keybinds.lighting {
            next.keybinds.lighting = lighting;
        }
    }
    normalize_config(next)
}

fn resolve_locale_path(app: &AppHandle, code: &str) -> Option<PathBuf> {
    let candidate = format!("config/locales/{}.json", code);
    app.path().resolve(candidate, BaseDirectory::Resource).ok()
}

fn resolve_ffmpeg_path(app: &AppHandle) -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    let candidate = "bin/ffmpeg/macos/ffmpeg";
    #[cfg(target_os = "windows")]
    let candidate = "bin/ffmpeg/windows/ffmpeg.exe";
    #[cfg(target_os = "linux")]
    let candidate = "bin/ffmpeg/linux/ffmpeg";

    let path = app.path().resolve(candidate, BaseDirectory::Resource).ok();
    if let Some(resolved) = path.as_ref() {
        if resolved.exists() {
            return path;
        }
    }

    find_in_path("ffmpeg")
}

fn find_in_path(binary: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for path in std::env::split_paths(&path_var) {
        let candidate = path.join(binary);
        if candidate.exists() {
            return Some(candidate);
        }
        #[cfg(target_os = "windows")]
        {
            let candidate = path.join(format!("{}.exe", binary));
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }
    None
}

fn generate_waveform_with_ffmpeg(
    ffmpeg_path: &Path,
    input_path: &Path,
    width: usize,
    sample_rate: u32,
) -> Result<TrackWaveform, String> {
    let output = Command::new(ffmpeg_path)
        .arg("-hide_banner")
        .arg("-loglevel")
        .arg("error")
        .arg("-i")
        .arg(input_path)
        .arg("-vn")
        .arg("-ac")
        .arg("2")
        .arg("-ar")
        .arg(sample_rate.to_string())
        .arg("-f")
        .arg("f32le")
        .arg("pipe:1")
        .output()
        .map_err(|err| format!("ffmpeg failed: {}", err))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("ffmpeg error: {}", stderr));
    }

    let pcm = output.stdout;
    if pcm.is_empty() {
        return Err("ffmpeg produced no audio data".to_string());
    }

    let sample_count = pcm.len() / 4;
    let frame_count = sample_count / 2;
    if frame_count == 0 {
        return Err("ffmpeg produced empty audio stream".to_string());
    }

    let frames_per_col = std::cmp::max(1, frame_count / width.max(1));
    let duration_seconds = frame_count as f64 / sample_rate as f64;
    let bin_duration_seconds = duration_seconds / width.max(1) as f64;

    let mut bins = Vec::with_capacity(width);
    let mut frame = 0usize;

    for _ in 0..width {
        let end = std::cmp::min(frame_count, frame + frames_per_col);
        let mut peak = 0.0f32;
        while frame < end {
            let idx = frame * 2;
            let l = read_f32_le(&pcm, idx);
            let r = read_f32_le(&pcm, idx + 1);
            let a = l.abs().max(r.abs());
            if a > peak {
                peak = a;
            }
            frame += 1;
        }
        let amp = peak.clamp(0.0, 1.0) as f64;
        bins.push(TrackWaveformBin {
            min: -amp,
            max: amp,
            rms: amp,
            low: 0.0,
            mid: 0.0,
            high: 0.0,
        });
    }

    Ok(TrackWaveform {
        bins,
        bin_duration_seconds,
    })
}

fn read_f32_le(bytes: &[u8], frame_index: usize) -> f32 {
    let start = frame_index * 4;
    if start + 4 > bytes.len() {
        return 0.0;
    }
    let raw = [bytes[start], bytes[start + 1], bytes[start + 2], bytes[start + 3]];
    f32::from_le_bytes(raw)
}

fn load_locale(app: &AppHandle, code: &str) -> serde_json::Value {
    let defaults = config_defaults();
    let safe_code = if code.trim().is_empty() {
        defaults.language
    } else {
        code.trim().to_string()
    };
    let primary = resolve_locale_path(app, &safe_code);
    let fallback = resolve_locale_path(app, "en");
    let resolve_fs_locale = |lang: &str| -> Option<PathBuf> {
        let cwd = std::env::current_dir().ok()?;
        let candidates = [
            cwd.join(format!("../config/locales/{}.json", lang)),
            cwd.join(format!("../../config/locales/{}.json", lang)),
            cwd.join(format!("config/locales/{}.json", lang)),
        ];
        for candidate in candidates {
            if candidate.exists() {
                return Some(candidate);
            }
        }
        None
    };
    let try_read = |path: Option<PathBuf>| -> Option<serde_json::Value> {
        let path = path?;
        let raw = fs::read_to_string(path).ok()?;
        serde_json::from_str(&raw).ok()
    };
    try_read(primary)
        .or_else(|| try_read(fallback))
        .or_else(|| try_read(resolve_fs_locale(&safe_code)))
        .or_else(|| try_read(resolve_fs_locale("en")))
        .unwrap_or_else(|| serde_json::json!({}))
}

fn system_root() -> PathBuf {
    std::env::current_dir()
        .ok()
        .and_then(|dir| dir.ancestors().last().map(Path::to_path_buf))
        .unwrap_or_else(|| PathBuf::from("."))
}

fn resolve_file_path(input: &str) -> Option<PathBuf> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return None;
    }
    let path = PathBuf::from(trimmed);
    if path.is_absolute() {
        Some(path)
    } else {
        std::env::current_dir().ok().map(|cwd| cwd.join(path))
    }
}

fn is_scene_file_path(path: &str) -> bool {
    let lower = path.to_lowercase();
    lower.ends_with(".nveal")
        || lower.ends_with(".nveal.json")
        || lower.ends_with(".nval")
        || lower.ends_with(".nval.json")
}

fn extract_scene_path(args: &[String]) -> Option<String> {
    args.iter()
        .filter(|arg| !arg.trim().is_empty() && !arg.starts_with('-'))
        .find(|arg| is_scene_file_path(arg))
        .cloned()
}

fn emit_engine_state(app: &AppHandle, state: EngineState) {
    let _ = app.emit("engine:state", state);
}

fn directory_mtime(path: &Path) -> Option<u64> {
    fs::metadata(path)
        .ok()
        .and_then(|meta| meta.modified().ok())
        .and_then(|mtime| mtime.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs())
}

fn list_directories_cached(
    cache: &Mutex<HashMap<String, DirectoryCacheEntry>>,
    target_path: Option<String>,
) -> Result<DirectoryListResponse, String> {
    let base_path = match target_path {
        Some(path) if !path.trim().is_empty() => PathBuf::from(path),
        _ => system_root(),
    };
    let base_path = base_path
        .canonicalize()
        .unwrap_or_else(|_| base_path.clone());
    let key = base_path.to_string_lossy().to_string();
    let current_mtime = directory_mtime(&base_path);
    if let Some(entry) = cache.lock().get(&key) {
        if entry.mtime == current_mtime {
            return Ok(entry.data.clone());
        }
    }

    let entries = fs::read_dir(&base_path)
        .map_err(|err| format!("Failed to read directory: {}", err))?;

    let mut directories: Vec<DirectoryEntry> = Vec::new();
    let mut files: Vec<DirectoryFile> = Vec::new();
    for entry in entries.flatten() {
        let file_type = match entry.file_type() {
            Ok(file_type) => file_type,
            Err(_) => continue,
        };
        let file_name = entry.file_name().to_string_lossy().to_string();
        if file_name.starts_with('.') {
            continue;
        }
        let full_path = entry.path();
        if file_type.is_dir() {
            directories.push(DirectoryEntry {
                name: file_name,
                path: full_path.to_string_lossy().to_string(),
            });
        } else if file_type.is_file() {
            let extension = full_path
                .extension()
                .and_then(|ext| ext.to_str())
                .map(|ext| format!(".{}", ext.to_lowercase()))
                .unwrap_or_default();
            if !SUPPORTED_AUDIO_EXTENSIONS.contains(&extension.as_str()) {
                continue;
            }
            let title = full_path
                .file_stem()
                .and_then(|stem| stem.to_str())
                .unwrap_or(&file_name)
                .to_string();
            files.push(DirectoryFile {
                name: file_name,
                path: full_path.to_string_lossy().to_string(),
                title,
                artist: None,
                bpm: None,
                duration_seconds: None,
                hot_cues: Vec::new(),
                waveform: None,
            });
        }
    }

    directories.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    files.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    let parent = base_path.parent().map(|path| path.to_string_lossy().to_string());
    let data = DirectoryListResponse {
        path: base_path.to_string_lossy().to_string(),
        parent,
        directories,
        files,
    };
    cache.lock().insert(
        key,
        DirectoryCacheEntry {
            mtime: current_mtime,
            data: data.clone(),
        },
    );
    Ok(data)
}

#[tauri::command]
fn ping_engine(state: State<AppState>) -> Result<String, String> {
    state.engine.ping()
}

#[tauri::command]
fn lighting_ping() -> Result<String, String> {
    let engine = lighting::LightingEngine;
    Ok(engine.ping())
}

#[tauri::command]
fn engine_get_decks(
    state: State<AppState>,
) -> Result<Vec<nevealdj_sound_engine::DeckState>, String> {
    state.engine.get_decks()
}

#[tauri::command]
fn engine_get_state(state: State<AppState>) -> Result<EngineState, String> {
    state.engine.get_state()
}

#[tauri::command]
fn engine_get_deck(
    state: State<AppState>,
    deck_id: u8,
) -> Result<nevealdj_sound_engine::DeckState, String> {
    if deck_id < 1 || deck_id > 6 {
        return Err("Invalid deck id".to_string());
    }
    state
        .engine
        .get_deck(deck_id)?
        .ok_or_else(|| "Deck not found".to_string())
}

#[tauri::command]
fn engine_load_deck(
    app: AppHandle,
    state: State<AppState>,
    payload: DeckLoadPayload,
) -> Result<Vec<nevealdj_sound_engine::DeckState>, String> {
    if payload.deck_id < 1 || payload.deck_id > 6 {
        return Err("Invalid deck id".to_string());
    }
    let resolved = resolve_file_path(&payload.file_path)
        .ok_or_else(|| "File path is required".to_string())?;
    state
        .engine
        .load_deck(payload.deck_id, resolved.to_string_lossy().to_string())?;
    let metadata = match nevealdj_sound_engine::get_track_metadata(
        resolved.to_string_lossy().to_string(),
    ) {
        Ok(meta) => Some(meta),
        Err(err) => {
            eprintln!("[metadata] Failed to read track after load: {}", err);
            None
        }
    };
    state
        .deck_metadata
        .lock()
        .insert(payload.deck_id, metadata);
    let decks = state.engine.get_decks()?;
    emit_engine_state(&app, state.engine.get_state()?);
    Ok(decks)
}

#[tauri::command]
fn engine_toggle_playback(
    app: AppHandle,
    state: State<AppState>,
    deck_id: u8,
) -> Result<nevealdj_sound_engine::DeckState, String> {
    if deck_id < 1 || deck_id > 6 {
        return Err("Invalid deck id".to_string());
    }
    let deck_state = state.engine.toggle_playback(deck_id)?;
    emit_engine_state(&app, state.engine.get_state()?);
    Ok(deck_state)
}

#[tauri::command]
fn engine_clear_deck(
    app: AppHandle,
    state: State<AppState>,
    deck_id: u8,
) -> Result<nevealdj_sound_engine::DeckState, String> {
    if deck_id < 1 || deck_id > 6 {
        return Err("Invalid deck id".to_string());
    }
    let deck_state = state.engine.clear_deck(deck_id)?;
    state.deck_metadata.lock().remove(&deck_id);
    emit_engine_state(&app, state.engine.get_state()?);
    Ok(deck_state)
}

#[tauri::command]
fn engine_set_deck_volume(
    app: AppHandle,
    state: State<AppState>,
    payload: DeckVolumePayload,
) -> Result<nevealdj_sound_engine::DeckState, String> {
    if payload.deck_id < 1 || payload.deck_id > 6 {
        return Err("Invalid deck id".to_string());
    }
    if !payload.volume.is_finite() {
        return Err("Invalid volume value".to_string());
    }
    let deck_state = state.engine.set_deck_volume(payload.deck_id, payload.volume)?;
    emit_engine_state(&app, state.engine.get_state()?);
    Ok(deck_state)
}

#[tauri::command]
fn engine_set_deck_position(
    app: AppHandle,
    state: State<AppState>,
    payload: DeckPositionPayload,
) -> Result<nevealdj_sound_engine::DeckState, String> {
    if payload.deck_id < 1 || payload.deck_id > 6 {
        return Err("Invalid deck id".to_string());
    }
    if !payload.position_seconds.is_finite() || payload.position_seconds < 0.0 {
        return Err("Invalid position value".to_string());
    }
    let deck_state = state
        .engine
        .set_deck_position(payload.deck_id, payload.position_seconds)?;
    emit_engine_state(&app, state.engine.get_state()?);
    Ok(deck_state)
}

#[tauri::command]
fn engine_set_deck_pitch(
    app: AppHandle,
    state: State<AppState>,
    payload: DeckPitchPayload,
) -> Result<nevealdj_sound_engine::DeckState, String> {
    if payload.deck_id < 1 || payload.deck_id > 6 {
        return Err("Invalid deck id".to_string());
    }
    if !payload.pitch_percent.is_finite() {
        return Err("Invalid pitch value".to_string());
    }
    let deck_state = state
        .engine
        .set_deck_pitch(payload.deck_id, payload.pitch_percent)?;
    emit_engine_state(&app, state.engine.get_state()?);
    Ok(deck_state)
}

#[tauri::command]
fn engine_set_deck_eq(
    app: AppHandle,
    state: State<AppState>,
    payload: DeckEqPayload,
) -> Result<nevealdj_sound_engine::DeckState, String> {
    if payload.deck_id < 1 || payload.deck_id > 6 {
        return Err("Invalid deck id".to_string());
    }
    if !payload.low_db.is_finite()
        || !payload.mid_db.is_finite()
        || !payload.high_db.is_finite()
    {
        return Err("Invalid EQ values".to_string());
    }
    let deck_state = state.engine.set_deck_eq(
        payload.deck_id,
        payload.low_db,
        payload.mid_db,
        payload.high_db,
    )?;
    emit_engine_state(&app, state.engine.get_state()?);
    Ok(deck_state)
}

#[tauri::command]
fn browser_list_directories(
    state: State<AppState>,
    target_path: Option<String>,
) -> Result<DirectoryListResponse, String> {
    list_directories_cached(&state.directory_cache, target_path)
}

#[tauri::command]
async fn metadata_get_track(file_path: String) -> Result<TrackMetadata, String> {
    let resolved = resolve_file_path(&file_path)
        .ok_or_else(|| "File path is required".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        nevealdj_sound_engine::get_track_metadata(resolved.to_string_lossy().to_string())
            .map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| format!("Metadata task failed: {}", err))?
}

#[tauri::command]
async fn metadata_get_track_bpm(file_path: String) -> Result<Option<f64>, String> {
    let resolved = resolve_file_path(&file_path)
        .ok_or_else(|| "File path is required".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        nevealdj_sound_engine::get_track_bpm(resolved.to_string_lossy().to_string())
            .map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| format!("Metadata task failed: {}", err))?
}

#[tauri::command]
async fn audio_generate_waveform(app: AppHandle, file_path: String) -> Result<TrackWaveform, String> {
    let resolved = resolve_file_path(&file_path)
        .ok_or_else(|| "File path is required".to_string())?;
    let ffmpeg_path = resolve_ffmpeg_path(&app);
    tauri::async_runtime::spawn_blocking(move || {
        let has_bands = |waveform: &TrackWaveform| {
            waveform.bins.iter().any(|bin| {
                bin.low.abs() > 0.0 || bin.mid.abs() > 0.0 || bin.high.abs() > 0.0
            })
        };
        if let Some(ffmpeg) = ffmpeg_path {
            if let Ok(waveform) = generate_waveform_with_ffmpeg(&ffmpeg, &resolved, 12000, 44_100) {
                eprintln!(
                    "[lighting] generated waveform {} bins with ffmpeg",
                    waveform.bins.len()
                );
                if has_bands(&waveform) {
                    return Ok(waveform);
                }
                eprintln!("[lighting] ffmpeg waveform missing bands, retrying with FFT");
                let path = resolved.to_string_lossy().to_string();
                if let Ok(waveform) = nevealdj_sound_engine::generate_track_waveform(path.clone()) {
                    eprintln!(
                        "[lighting] generated waveform {} bins for {}",
                        waveform.bins.len(),
                        path
                    );
                    return Ok(waveform);
                }
                return Ok(waveform);
            }
        }
        let path = resolved.to_string_lossy().to_string();
        let waveform =
            nevealdj_sound_engine::generate_track_waveform(path.clone()).map_err(|err| err.to_string())?;
        eprintln!(
            "[lighting] generated waveform {} bins for {}",
            waveform.bins.len(),
            path
        );
        Ok(waveform)
    })
    .await
    .map_err(|err| format!("Waveform task failed: {}", err))?
}

#[tauri::command]
async fn audio_read_bytes(file_path: String) -> Result<Vec<u8>, String> {
    let resolved = resolve_file_path(&file_path)
        .ok_or_else(|| "File path is required".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::read(resolved).map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| format!("Audio read task failed: {}", err))?
}

#[tauri::command]
fn lighting_audio_state(state: State<AppState>) -> Result<LightingAudioState, String> {
    state.engine.lighting_state()
}

#[tauri::command]
fn lighting_audio_load(state: State<AppState>, file_path: String) -> Result<LightingAudioState, String> {
    let resolved = resolve_file_path(&file_path)
        .ok_or_else(|| "File path is required".to_string())?;
    state.engine.lighting_load(resolved.to_string_lossy().to_string())
}

#[tauri::command]
fn lighting_audio_play(state: State<AppState>, position_seconds: f64) -> Result<LightingAudioState, String> {
    state.engine.lighting_play(position_seconds)
}

#[tauri::command]
fn lighting_audio_pause(state: State<AppState>) -> Result<LightingAudioState, String> {
    state.engine.lighting_pause()
}

#[tauri::command]
fn lighting_audio_seek(state: State<AppState>, position_seconds: f64) -> Result<LightingAudioState, String> {
    state.engine.lighting_seek(position_seconds)
}

#[tauri::command]
fn lighting_audio_set_rate(state: State<AppState>, rate: f64) -> Result<LightingAudioState, String> {
    state.engine.lighting_set_rate(rate)
}

#[tauri::command]
fn lighting_audio_clear(state: State<AppState>) -> Result<LightingAudioState, String> {
    state.engine.lighting_clear()
}

#[tauri::command]
async fn metadata_update_track(payload: MetadataUpdatePayload) -> Result<TrackMetadata, String> {
    let resolved = resolve_file_path(&payload.file_path)
        .ok_or_else(|| "File path is required".to_string())?;
    let updates = payload
        .updates
        .or(payload.metadata)
        .ok_or_else(|| "No metadata updates provided".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        nevealdj_sound_engine::update_track_metadata(
            resolved.to_string_lossy().to_string(),
            updates,
        )
        .map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| format!("Metadata task failed: {}", err))?
}

#[tauri::command]
fn deck_get_track_metadata(
    state: State<AppState>,
    deck_id: u8,
) -> Result<Option<TrackMetadata>, String> {
    if deck_id < 1 || deck_id > 6 {
        return Err("Invalid deck id".to_string());
    }
    Ok(state
        .deck_metadata
        .lock()
        .get(&deck_id)
        .cloned()
        .unwrap_or(None))
}

#[tauri::command]
fn config_get(state: State<AppState>) -> Result<AppConfig, String> {
    let mut config = load_config(&state.config_path);
    if config.lighting.dir.is_none() {
        if let Ok(dir) = lighting::lighting_scenes_dir() {
            config.lighting.dir = Some(dir);
            persist_config(&state.config_path, &config);
        }
    }
    Ok(config)
}

#[tauri::command]
fn config_set(state: State<AppState>, partial: PartialAppConfig) -> Result<AppConfig, String> {
    let current = load_config(&state.config_path);
    let next = merge_config(current, partial);
    persist_config(&state.config_path, &next);
    let _ = lighting::set_scenes_dir(next.lighting.dir.clone());
    Ok(next)
}

#[tauri::command]
fn config_get_locale(app: AppHandle, state: State<AppState>) -> Result<LocaleResponse, String> {
    let config = load_config(&state.config_path);
    let strings = load_locale(&app, &config.language);
    Ok(LocaleResponse {
        language: config.language,
        strings,
    })
}

#[tauri::command]
fn lighting_create_scene(
    state: State<AppState>,
    name: String,
) -> Result<lighting::SceneMeta, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Scene name is required".to_string());
    }
    let created = lighting::create_scene(trimmed.to_string()).map_err(|err| err.to_string())?;
    let mut config = load_config(&state.config_path);
    let dir = lighting::lighting_scenes_dir().map_err(|err| err.to_string())?;
    config.lighting.path = Some(created.path.clone());
    config.lighting.dir = Some(dir);
    persist_config(&state.config_path, &config);
    Ok(created)
}

#[tauri::command]
fn lighting_list_scenes() -> Result<Vec<lighting::SceneMeta>, String> {
    lighting::list_scenes().map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_get_scenes_dir() -> Result<String, String> {
    lighting::lighting_scenes_dir().map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_get_default_scenes_dir() -> Result<String, String> {
    lighting::lighting_default_scenes_dir().map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_read_scene(path: Option<String>) -> Result<lighting::Scene, String> {
    lighting::read_scene(path).map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_set_active(path: String) -> Result<lighting::SceneMeta, String> {
    if path.trim().is_empty() {
        return Err("Scene path is required".to_string());
    }
    lighting::set_active_scene(path).map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_get_active() -> Result<Option<lighting::SceneMeta>, String> {
    lighting::get_active_scene().map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_new_device() -> Result<lighting::LightingDevice, String> {
    lighting::create_device_template().map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_add_device(payload: LightingAddDevicePayload) -> Result<lighting::Scene, String> {
    lighting::add_device_to_scene(
        payload.path,
        payload.device_type,
        payload.device_type_id,
    )
    .map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_delete_device(path: Option<String>, device_id: String) -> Result<lighting::Scene, String> {
    if device_id.trim().is_empty() {
        return Err("deviceId is required".to_string());
    }
    lighting::delete_device_from_scene(path, device_id).map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_set_device_channel(
    path: Option<String>,
    device_id: String,
    channel: Option<u32>,
) -> Result<lighting::Scene, String> {
    if device_id.trim().is_empty() {
        return Err("deviceId is required".to_string());
    }
    let validated = channel.map(|value| value.max(0));
    lighting::set_device_channel(path, device_id, validated).map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_set_device_meta(payload: serde_json::Value) -> Result<lighting::Scene, String> {
    let payload = payload
        .get("payload")
        .cloned()
        .unwrap_or(payload);
    let device_id = payload
        .get("deviceId")
        .and_then(|value| value.as_str())
        .ok_or_else(|| "deviceId is required".to_string())?;
    let path = payload
        .get("path")
        .and_then(|value| value.as_str())
        .map(|value| value.to_string());
    let name = payload
        .get("name")
        .and_then(|value| value.as_str())
        .map(|value| value.to_string());
    let enabled = payload.get("enabled").and_then(|value| value.as_bool());
    let device_type = payload
        .get("deviceType")
        .and_then(|value| value.as_str())
        .map(|value| value.to_string());
    let device_type_id = payload
        .get("deviceTypeId")
        .or_else(|| payload.get("device_type_id"))
        .and_then(|value| value.as_str())
        .map(|value| value.to_string());
    let channels = payload.get("channels").and_then(|value| value.as_array()).map(|arr| {
        serde_json::from_value(serde_json::Value::Array(arr.clone())).unwrap_or_default()
    });
    let x = payload.get("x").and_then(|value| value.as_f64());
    let y = payload.get("y").and_then(|value| value.as_f64());
    let rotation = payload.get("rotation").and_then(|value| value.as_f64());
    let beam_height = payload
        .get("beamHeight")
        .or_else(|| payload.get("beam_height"))
        .and_then(|value| value.as_f64());
    let folder_id = payload
        .get("folderId")
        .or_else(|| payload.get("folder_id"))
        .and_then(|value| value.as_str())
        .map(|value| value.to_string());
    lighting::set_device_meta(
        path,
        device_id.to_string(),
        name,
        enabled,
        device_type,
        device_type_id,
        channels,
        x,
        y,
        rotation,
        beam_height,
        folder_id,
    )
    .map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_set_device_types(
    payload: LightingSetDeviceTypesPayload,
) -> Result<lighting::Scene, String> {
    let scene =
        lighting::set_scene_device_types(payload.path, payload.device_types).map_err(|err| {
            err.to_string()
        })?;
    let _ = lighting::flush_scene_writes();
    Ok(scene)
}

#[tauri::command]
fn lighting_set_device_folders(
    payload: LightingSetDeviceFoldersPayload,
) -> Result<lighting::Scene, String> {
    let scene = lighting::set_scene_device_folders(payload.path, payload.device_folders)
        .map_err(|err| err.to_string())?;
    let _ = lighting::flush_scene_writes();
    Ok(scene)
}

#[tauri::command]
fn lighting_set_trusses(payload: LightingSetTrussesPayload) -> Result<lighting::Scene, String> {
    lighting::set_scene_trusses(payload.path, payload.trusses).map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_set_layout_unit(path: Option<String>, unit: String) -> Result<lighting::Scene, String> {
    if path.as_ref().map(|p| p.trim().is_empty()).unwrap_or(true) {
        return Err("Scene path is required".to_string());
    }
    if unit.trim().is_empty() {
        return Err("Layout unit is required".to_string());
    }
    lighting::set_scene_layout_unit(path, unit).map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_set_cues(payload: serde_json::Value) -> Result<lighting::Scene, String> {
    let payload = payload
        .get("payload")
        .cloned()
        .unwrap_or(payload);
    let parsed: LightingSetCuesPayload =
        serde_json::from_value(payload).map_err(|err| err.to_string())?;
    lighting::set_scene_cues(parsed.path, parsed.cues, parsed.cue_smooth_ms)
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_undo_scene(path: Option<String>) -> Result<lighting::Scene, String> {
    lighting::undo_scene(path).map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_get_dmx_value(channel: u32) -> Result<u32, String> {
    lighting::get_dmx_value(channel).map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_set_dmx_value(channel: u32, value: u32) -> Result<(), String> {
    lighting::set_dmx_value(channel, value).map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_get_dmx_universe() -> Result<Vec<u32>, String> {
    lighting::get_dmx_universe().map_err(|err| err.to_string())
}

#[tauri::command]
fn lighting_list_device_types() -> Result<Vec<lighting::DeviceTypeInfo>, String> {
    Ok(lighting::list_device_types())
}

#[tauri::command]
fn lighting_open_scenes_dir(app: AppHandle) -> Result<String, String> {
    let dir = lighting::lighting_scenes_dir().map_err(|err| err.to_string())?;
    app.opener()
        .open_path(dir.clone(), None::<&str>)
        .map_err(|err| err.to_string())?;
    Ok(dir)
}

#[tauri::command]
fn app_get_pending_open_scene(state: State<AppState>) -> Option<String> {
    state.pending_open_scene.lock().take()
}

#[tauri::command]
fn log_error(payload: ErrorPayload) {
    eprintln!(
        "[frontend-error] {} | stack: {:?} | extra: {:?}",
        payload.message, payload.stack, payload.extra
    );
}

fn start_meter_broadcast(app: AppHandle) {
    tauri::async_runtime::spawn_blocking(move || loop {
        thread::sleep(Duration::from_millis(METER_BROADCAST_INTERVAL_MS));
        let state = app.state::<AppState>();
        if let Ok(engine_state) = state.engine.get_state() {
            emit_engine_state(&app, engine_state);
        }
    });
}

fn main() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init());

    #[cfg(target_os = "windows")]
    {
        builder = builder.plugin(tauri_plugin_decorum::init());
    }

    builder
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.set_decorations(true);
                }
            }
            #[cfg(target_os = "windows")]
            {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.set_decorations(false);
                }
            }
            let config_dir = app
                .path()
                .app_config_dir()
                .context("failed to resolve config dir")?;
            let config_path = config_dir.join("app-config.json");
            let config = load_config(&config_path);
            let state = AppState {
                engine: start_engine_thread(),
                deck_metadata: Mutex::new(HashMap::new()),
                directory_cache: Mutex::new(HashMap::new()),
                pending_open_scene: Mutex::new(None),
                config_path,
            };
            app.manage(state);
            let _ = lighting::set_scenes_dir(config.lighting.dir.clone());
            if let Err(err) = lighting::init() {
                eprintln!("[lighting_engine] init failed: {}", err);
            }
            let app_handle = app.handle();
            start_meter_broadcast(app_handle.clone());
            if let Some(scene) = extract_scene_path(&std::env::args().collect::<Vec<_>>()) {
                let state = app_handle.state::<AppState>();
                *state.pending_open_scene.lock() = Some(scene);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ping_engine,
            lighting_ping,
            engine_get_decks,
            engine_get_state,
            engine_get_deck,
            engine_load_deck,
            engine_toggle_playback,
            engine_clear_deck,
            engine_set_deck_volume,
            engine_set_deck_position,
            engine_set_deck_pitch,
            engine_set_deck_eq,
            browser_list_directories,
            metadata_get_track,
            metadata_get_track_bpm,
            audio_generate_waveform,
            audio_read_bytes,
            lighting_audio_state,
            lighting_audio_load,
            lighting_audio_play,
            lighting_audio_pause,
            lighting_audio_seek,
            lighting_audio_set_rate,
            lighting_audio_clear,
            metadata_update_track,
            deck_get_track_metadata,
            config_get,
            config_set,
            config_get_locale,
            lighting_create_scene,
            lighting_list_scenes,
            lighting_get_scenes_dir,
            lighting_get_default_scenes_dir,
            lighting_read_scene,
            lighting_set_active,
            lighting_get_active,
            lighting_new_device,
            lighting_add_device,
            lighting_delete_device,
            lighting_set_device_channel,
            lighting_set_device_meta,
            lighting_set_device_types,
            lighting_set_device_folders,
            lighting_set_trusses,
            lighting_set_layout_unit,
            lighting_set_cues,
            lighting_undo_scene,
            lighting_get_dmx_value,
            lighting_set_dmx_value,
            lighting_get_dmx_universe,
            lighting_list_device_types,
            lighting_open_scenes_dir,
            app_get_pending_open_scene,
            log_error,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|_app_handle, event| match event {
            tauri::RunEvent::ExitRequested { .. } => {
                if let Err(err) = lighting::flush_scene_writes() {
                    eprintln!("[lighting:flush-scene-writes] failed: {}", err);
                }
            }
            _ => {}
        });
}
