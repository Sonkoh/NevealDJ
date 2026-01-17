use anyhow::Context;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::mpsc,
    thread,
    time::{Duration, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri::path::BaseDirectory;
use tauri_plugin_opener::OpenerExt;

use nevealdj_lighting_engine as lighting;
use nevealdj_sound_engine::{
    DjEngine, EngineState, HotCueMetadata, TrackMetadata, TrackMetadataUpdate, TrackWaveform,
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
struct AppConfig {
    language: String,
    mixer: MixerConfig,
    lighting: LightingConfig,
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
struct PartialAppConfig {
    language: Option<String>,
    mixer: Option<PartialMixerConfig>,
    lighting: Option<PartialLightingConfig>,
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
}

enum EngineResponse {
    Ping(String),
    Decks(Vec<nevealdj_sound_engine::DeckState>),
    State(EngineState),
    Deck(Option<nevealdj_sound_engine::DeckState>),
    DeckState(nevealdj_sound_engine::DeckState),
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
    normalize_config(next)
}

fn resolve_locale_path(app: &AppHandle, code: &str) -> Option<PathBuf> {
    let candidate = format!("config/locales/{}.json", code);
    app.path().resolve(candidate, BaseDirectory::Resource).ok()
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
    let try_read = |path: Option<PathBuf>| -> Option<serde_json::Value> {
        let path = path?;
        let raw = fs::read_to_string(path).ok()?;
        serde_json::from_str(&raw).ok()
    };
    try_read(primary)
        .or_else(|| try_read(fallback))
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

fn emit_open_scene(app: &AppHandle, state: &AppState, path: String) {
    *state.pending_open_scene.lock() = Some(path.clone());
    let _ = app.emit("app:open-file", path);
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
    Ok(load_config(&state.config_path))
}

#[tauri::command]
fn config_set(state: State<AppState>, partial: PartialAppConfig) -> Result<AppConfig, String> {
    let current = load_config(&state.config_path);
    let next = merge_config(current, partial);
    persist_config(&state.config_path, &next);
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
fn lighting_set_cues(payload: LightingSetCuesPayload) -> Result<lighting::Scene, String> {
    lighting::set_scene_cues(payload.path, payload.cues, payload.cue_smooth_ms)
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
    let mut builder = tauri::Builder::default().plugin(tauri_plugin_opener::init());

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
            let state = AppState {
                engine: start_engine_thread(),
                deck_metadata: Mutex::new(HashMap::new()),
                directory_cache: Mutex::new(HashMap::new()),
                pending_open_scene: Mutex::new(None),
                config_path,
            };
            app.manage(state);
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
            metadata_update_track,
            deck_get_track_metadata,
            config_get,
            config_set,
            config_get_locale,
            lighting_create_scene,
            lighting_list_scenes,
            lighting_get_scenes_dir,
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
