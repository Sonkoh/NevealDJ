use crate::dj::cache_path::cache_subdir;
use crate::dj::deck::HotCue;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

const TRACK_HOT_CUES_VERSION: u8 = 1;
const HOT_CUE_SLOTS: usize = 8;
const CONFIG_CACHE_DIR: &str = "config";
const TRACK_HOT_CUES_FILE: &str = "track_hotcues.json";
static TRACK_HOT_CUES_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

#[derive(Serialize, Deserialize)]
struct TrackHotCuesFile {
    v: u8,
    tracks: HashMap<String, TrackHotCuesData>,
}

#[derive(Serialize, Deserialize, Default)]
struct TrackHotCuesData {
    hot_cues: Vec<Option<HotCue>>,
}

impl Default for TrackHotCuesFile {
    fn default() -> Self {
        Self {
            v: TRACK_HOT_CUES_VERSION,
            tracks: HashMap::new(),
        }
    }
}

pub fn load_track_hot_cues(path: &Path) -> Vec<Option<HotCue>> {
    let lock = TRACK_HOT_CUES_LOCK.get_or_init(|| Mutex::new(()));
    let Ok(_guard) = lock.lock() else {
        return default_hot_cues();
    };

    let Ok(settings) = read_track_hot_cues_locked() else {
        return default_hot_cues();
    };

    settings
        .tracks
        .get(&track_key(path))
        .map(|data| normalize_hot_cues(&data.hot_cues))
        .unwrap_or_else(default_hot_cues)
}

pub fn store_track_hot_cues(path: &Path, hot_cues: &[Option<HotCue>]) -> Result<(), String> {
    let lock = TRACK_HOT_CUES_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock
        .lock()
        .map_err(|_| "No se pudo bloquear metadata de hotcues".to_string())?;

    let mut settings = read_track_hot_cues_locked()?;
    settings.tracks.insert(
        track_key(path),
        TrackHotCuesData {
            hot_cues: normalize_hot_cues(hot_cues),
        },
    );
    write_track_hot_cues_locked(&settings)
}

fn read_track_hot_cues_locked() -> Result<TrackHotCuesFile, String> {
    let path = track_hot_cues_path()?;
    let payload = match std::fs::read_to_string(&path) {
        Ok(content) => content,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(TrackHotCuesFile::default()),
        Err(err) => {
            return Err(format!(
                "No se pudo leer metadata de hotcues '{}': {}",
                path.display(),
                err
            ))
        }
    };

    let settings: TrackHotCuesFile = serde_json::from_str(&payload).unwrap_or_default();
    if settings.v != TRACK_HOT_CUES_VERSION {
        return Ok(TrackHotCuesFile::default());
    }

    Ok(settings)
}

fn write_track_hot_cues_locked(settings: &TrackHotCuesFile) -> Result<(), String> {
    let path = track_hot_cues_path()?;
    let payload = serde_json::to_string(settings)
        .map_err(|err| format!("No se pudo serializar metadata de hotcues: {}", err))?;
    std::fs::write(&path, payload).map_err(|err| {
        format!(
            "No se pudo guardar metadata de hotcues '{}': {}",
            path.display(),
            err
        )
    })
}

fn track_hot_cues_path() -> Result<PathBuf, String> {
    Ok(cache_subdir(CONFIG_CACHE_DIR)?.join(TRACK_HOT_CUES_FILE))
}

fn track_key(path: &Path) -> String {
    let key = path.to_string_lossy().to_string();
    if cfg!(target_os = "windows") {
        key.to_lowercase()
    } else {
        key
    }
}

fn normalize_hot_cues(hot_cues: &[Option<HotCue>]) -> Vec<Option<HotCue>> {
    let mut normalized = hot_cues
        .iter()
        .take(HOT_CUE_SLOTS)
        .map(|cue| cue.clone().map(sanitize_hot_cue))
        .collect::<Vec<_>>();

    if normalized.len() < HOT_CUE_SLOTS {
        normalized.resize(HOT_CUE_SLOTS, None);
    }

    normalized
}

fn sanitize_hot_cue(mut hot_cue: HotCue) -> HotCue {
    hot_cue.set_playback(hot_cue.playback());
    hot_cue.set_loop(hot_cue.loop_in_playback(), hot_cue.loop_out_playback());
    hot_cue
}

fn default_hot_cues() -> Vec<Option<HotCue>> {
    vec![None; HOT_CUE_SLOTS]
}
