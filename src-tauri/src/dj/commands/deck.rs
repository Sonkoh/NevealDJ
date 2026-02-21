use crate::dj::deck::Deck;
use crate::dj::analysis::{analyze_track_async, get_beatgrid as get_cached_beatgrid, get_waveform_chunk as get_cached_waveform_chunk, BeatGrid, TrackAnalysisMeta};
use crate::dj::tempo::get_track_tempo as analyze_track_tempo;
use crate::dj::track::Track;
use crate::dj::waveform::{build_waveform_with_limit, Waveform};
use crate::dj::workspace::WorkspaceHandler;
use serde::Serialize;
use std::path::Path;
use tauri::{AppHandle, Emitter, State};

#[tauri::command]
pub async fn get_deck(
    workspace: State<'_, WorkspaceHandler>,
    id: u8,
) -> Result<Option<Deck>, String> {
    Ok(workspace.mixer().await.get_deck(id).cloned())
}

#[tauri::command]
pub async fn get_waveform(
    path: String,
    max_points: Option<u32>,
) -> Result<Option<Waveform>, String> {
    let max_points = max_points.unwrap_or(0) as usize;
    let waveform = build_waveform_with_limit(Path::new(&path), max_points)?;
    Ok(Some(waveform))
}

#[tauri::command]
pub async fn get_track_tempo(path: String) -> Result<Option<f64>, String> {
    let tempo = analyze_track_tempo(Path::new(&path))?;
    Ok(Some(tempo))
}

#[tauri::command]
pub async fn analyze_track(app: AppHandle, path: String) -> Result<TrackAnalysisMeta, String> {
    analyze_track_async(app, path)
}

#[tauri::command]
pub async fn get_waveform_chunk(
    hash: String,
    level: u32,
    start_block: i64,
    block_count: u32,
) -> Result<Vec<u8>, String> {
    get_cached_waveform_chunk(&hash, level, start_block, block_count)
}

#[tauri::command]
pub async fn get_beatgrid(hash: String) -> Result<BeatGrid, String> {
    get_cached_beatgrid(&hash)
}

#[derive(Serialize)]
pub struct Folder {
    name: String,
    path: String,
}

#[tauri::command]
pub async fn get_browser(path: String) -> Result<Vec<Folder>, String> {
    let entries = std::fs::read_dir(&path)
        .map_err(|err| format!("No se pudo leer el path '{}': {}", path, err))?;

    let mut folders = Vec::new();

    for entry in entries {
        let entry =
            entry.map_err(|err| format!("No se pudo leer una entrada de '{}': {}", path, err))?;
        let file_type = entry.file_type().map_err(|err| {
            format!(
                "No se pudo obtener el tipo de entrada en '{}': {}",
                path, err
            )
        })?;

        if file_type.is_dir() {
            folders.push(Folder {
                name: entry.file_name().to_string_lossy().into_owned(),
                path: entry.path().to_string_lossy().into_owned(),
            });
        }
    }

    folders.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(folders)
}

#[tauri::command]
pub async fn get_browser_tracks(path: String) -> Result<Vec<Track>, String> {
    let entries = std::fs::read_dir(&path)
        .map_err(|err| format!("No se pudo leer el path '{}': {}", path, err))?;

    let mut tracks = Vec::new();

    for entry in entries {
        let entry =
            entry.map_err(|err| format!("No se pudo leer una entrada de '{}': {}", path, err))?;
        let file_type = entry.file_type().map_err(|err| {
            format!(
                "No se pudo obtener el tipo de entrada en '{}': {}",
                path, err
            )
        })?;

        if file_type.is_file() {
            let file_path = entry.path();
            if is_audio_file(&file_path) {
                tracks.push(Track::from_path(&file_path));
            }
        }
    }

    tracks.sort_by(|a, b| a.title().cmp(b.title()));
    Ok(tracks)
}

#[tauri::command]
pub async fn get_browser_track(path: String) -> Result<Vec<Track>, String> {
    get_browser_tracks(path).await
}

fn is_audio_file(path: &Path) -> bool {
    const AUDIO_EXTENSIONS: &[&str] = &[
        "mp3", "wav", "flac", "aac", "m4a", "ogg", "opus", "aiff", "aif", "wma", "alac",
    ];

    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };

    AUDIO_EXTENSIONS
        .iter()
        .any(|allowed| ext.eq_ignore_ascii_case(allowed))
}

#[tauri::command]
pub async fn load_deck(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
    path: String,
) -> Result<Option<Deck>, String> {
    let file_path = Path::new(&path);

    if !file_path.exists() {
        return Err(format!("El archivo no existe: '{}'", path));
    }

    if !file_path.is_file() {
        return Err(format!("El path no corresponde a un archivo: '{}'", path));
    }

    if !is_audio_file(file_path) {
        return Err(format!("El archivo no es un audio valido: '{}'", path));
    }

    if workspace.mixer().await.get_deck(deck).is_none() {
        return Ok(None);
    }

    {
        let audio_engine = workspace.audio_engine();
        audio_engine.load_deck(deck, file_path)?;
    }

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };

    deck_state.set_track(Track::from_path(file_path));
    deck_state.set_playing(false);
    deck_state.set_playback(0.0);
    let snapshot = deck_state.clone();
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn play_deck(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
) -> Result<Option<Deck>, String> {
    let track_path = {
        let mixer = workspace.mixer().await;
        let Some(deck_state) = mixer.get_deck(deck) else {
            return Ok(None);
        };

        let Some(track) = deck_state.track() else {
            return Err(format!("El deck {} no tiene ningun track cargado", deck));
        };

        track.path().to_string()
    };

    {
        let audio_engine = workspace.audio_engine();
        if !audio_engine.is_loaded(deck)? {
            audio_engine.load_deck(deck, Path::new(&track_path))?;
        }
        audio_engine.play_deck(deck)?;
    }

    let playback = {
        let audio_engine = workspace.audio_engine();
        audio_engine.playback_deck(deck)?
    };

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };
    deck_state.set_playing(true);
    deck_state.set_playback(playback);
    let snapshot = deck_state.clone();
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn pause_deck(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
) -> Result<Option<Deck>, String> {
    {
        let audio_engine = workspace.audio_engine();
        audio_engine.pause_deck(deck)?;
    }

    let playback = {
        let audio_engine = workspace.audio_engine();
        audio_engine.playback_deck(deck)?
    };

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };
    deck_state.set_playing(false);
    deck_state.set_playback(playback);
    let snapshot = deck_state.clone();
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}
