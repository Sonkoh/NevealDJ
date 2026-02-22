use crate::dj::deck::Deck;
use crate::dj::deck_modes::{store_deck_modes, DeckModes};
use crate::dj::analysis::{analyze_track_async, get_beatgrid as get_cached_beatgrid, get_waveform_chunk as get_cached_waveform_chunk, BeatGrid, TrackAnalysisMeta};
use crate::dj::tempo::{
    get_track_source_tempo as analyze_track_source_tempo,
};
use crate::dj::track::Track;
use crate::dj::waveform::{build_waveform_with_limit, Waveform};
use crate::dj::workspace::WorkspaceHandler;
use serde::Serialize;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;
use tauri::{AppHandle, Emitter, State};

const CUE_TAP_THRESHOLD_MS: u64 = 180;
const CUE_REDEFINE_DELTA_SECONDS: f64 = 0.005;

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
    let waveform = catch_unwind(AssertUnwindSafe(|| {
        build_waveform_with_limit(Path::new(&path), max_points)
    }))
    .map_err(|_| format!("Panic analizando waveform '{}'", path))??;
    Ok(Some(waveform))
}

#[tauri::command]
pub async fn get_track_tempo(path: String) -> Result<Option<f64>, String> {
    let tempo = catch_unwind(AssertUnwindSafe(|| analyze_track_source_tempo(Path::new(&path))))
        .map_err(|_| format!("Panic analizando BPM '{}'", path))??;
    Ok(Some(tempo))
}

#[tauri::command]
pub async fn get_track_source_tempo(path: String) -> Result<Option<f64>, String> {
    let tempo = catch_unwind(AssertUnwindSafe(|| analyze_track_source_tempo(Path::new(&path))))
        .map_err(|_| format!("Panic analizando BPM original '{}'", path))??;
    Ok(Some(tempo))
}

#[tauri::command]
pub async fn set_deck_playback_rate(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
    playback_rate: f64,
) -> Result<Option<Deck>, String> {
    if !playback_rate.is_finite() || playback_rate < 0.0 {
        return Err(format!("Playback rate invalido para deck {}: {}", deck, playback_rate));
    }

    let speed = sanitize_playback_rate(playback_rate);
    let playback_now = {
        let audio_engine = workspace.audio_engine();
        if audio_engine.is_loaded(deck)? {
            audio_engine.set_speed_deck(deck, speed)?;
            Some(audio_engine.playback_deck(deck)?)
        } else {
            None
        }
    };

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };

    if let Some(now) = playback_now {
        deck_state.set_playback(now);
    }
    deck_state.set_playback_rate(speed as f64);
    let snapshot = deck_state.clone();
    drop(mixer);
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn set_deck_vinyl(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
    vinyl: bool,
) -> Result<Option<Deck>, String> {
    let playback_now = {
        let audio_engine = workspace.audio_engine();
        if audio_engine.is_loaded(deck)? {
            Some(audio_engine.playback_deck(deck)?)
        } else {
            None
        }
    };

    let (snapshot, modes) = {
        let mut mixer = workspace.mixer_mut().await;
        let Some(deck_state) = mixer.get_deck_mut(deck) else {
            return Ok(None);
        };

        if let Some(now) = playback_now {
            deck_state.set_playback(now);
        }
        deck_state.set_vinyl(vinyl);
        let snapshot = deck_state.clone();
        let modes = DeckModes {
            vinyl: deck_state.vinyl(),
            slip: deck_state.slip(),
        };
        (snapshot, modes)
    };

    store_deck_modes(deck, modes)?;
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn set_deck_slip(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
    slip: bool,
) -> Result<Option<Deck>, String> {
    let playback_now = {
        let audio_engine = workspace.audio_engine();
        if audio_engine.is_loaded(deck)? {
            Some(audio_engine.playback_deck(deck)?)
        } else {
            None
        }
    };

    let (snapshot, modes) = {
        let mut mixer = workspace.mixer_mut().await;
        let Some(deck_state) = mixer.get_deck_mut(deck) else {
            return Ok(None);
        };

        if let Some(now) = playback_now {
            deck_state.set_playback(now);
        }
        deck_state.set_slip(slip);
        let snapshot = deck_state.clone();
        let modes = DeckModes {
            vinyl: deck_state.vinyl(),
            slip: deck_state.slip(),
        };
        (snapshot, modes)
    };

    store_deck_modes(deck, modes)?;
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn set_deck_cue(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
    playback: f64,
) -> Result<Option<Deck>, String> {
    if !playback.is_finite() || playback < 0.0 {
        return Err(format!(
            "Cue invalido para deck {}: {}",
            deck, playback
        ));
    }

    let playback_now = {
        let audio_engine = workspace.audio_engine();
        if audio_engine.is_loaded(deck)? {
            Some(audio_engine.playback_deck(deck)?)
        } else {
            None
        }
    };

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };

    let Some(track) = deck_state.track() else {
        return Err(format!("El deck {} no tiene ningun track cargado", deck));
    };

    let duration = track.duration().max(0.0);
    let clamped = if duration > 0.0 {
        playback.min(duration)
    } else {
        playback.max(0.0)
    };

    if let Some(now) = playback_now {
        deck_state.set_playback(now);
    }
    deck_state.set_cue_playback(Some(clamped));
    let snapshot = deck_state.clone();
    drop(mixer);
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn cue_deck_press(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
) -> Result<Option<Deck>, String> {
    let (
        track_path,
        track_duration,
        deck_target_rate,
        was_playing,
        cue_playback,
        deck_playback,
    ) = {
        let mixer = workspace.mixer().await;
        let Some(deck_state) = mixer.get_deck(deck) else {
            return Ok(None);
        };

        let Some(track) = deck_state.track() else {
            return Err(format!("El deck {} no tiene ningun track cargado", deck));
        };

        (
            track.path().to_string(),
            track.duration().max(0.0),
            deck_state.playback_rate(),
            deck_state.playing(),
            deck_state.cue_playback(),
            deck_state.playback().max(0.0),
        )
    };

    let speed = sanitize_playback_rate(deck_target_rate);
    let audio_engine = workspace.audio_engine();
    let should_reload = !audio_engine.is_loaded(deck)? || audio_engine.is_finished(deck)?;
    if should_reload {
        audio_engine.load_deck(deck, Path::new(&track_path))?;
        audio_engine.set_speed_deck(deck, speed)?;
    }

    let playback_now = audio_engine.playback_deck(deck).unwrap_or(deck_playback);
    let current_playback = if track_duration > 0.0 {
        playback_now.clamp(0.0, track_duration)
    } else {
        playback_now.max(0.0)
    };
    let cue_point = if track_duration > 0.0 {
        cue_playback.unwrap_or(current_playback).clamp(0.0, track_duration)
    } else {
        cue_playback.unwrap_or(current_playback).max(0.0)
    };

    if was_playing {
        audio_engine.cue_press_deck(deck, cue_point, false)?;
    } else {
        audio_engine.cue_press_deck(deck, cue_point, true)?;
    }

    let playback_after = audio_engine.playback_deck(deck).unwrap_or(cue_point);

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };

    deck_state.set_playing(false);
    deck_state.set_playback_rate(speed as f64);
    deck_state.set_cue_playback(Some(cue_point));

    if was_playing {
        deck_state.clear_cue_hold_state();
        deck_state.set_playback(playback_after);
    } else {
        deck_state.set_cue_previewing(true);
        deck_state.set_cue_hold_origin_playback(Some(current_playback));
        deck_state.set_cue_hold_return_playback(Some(cue_point));
        // While holding preview, keep deck playback pinned to origin position.
        deck_state.set_playback(current_playback);
    }

    let snapshot = deck_state.clone();
    drop(mixer);
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn cue_deck_release(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
    held_ms: u64,
) -> Result<Option<Deck>, String> {
    let (
        previewing,
        track_path,
        track_duration,
        cue_playback,
        hold_origin_playback,
        hold_return_playback,
        fallback_playback,
    ) = {
        let mixer = workspace.mixer().await;
        let Some(deck_state) = mixer.get_deck(deck) else {
            return Ok(None);
        };

        let Some(track) = deck_state.track() else {
            return Err(format!("El deck {} no tiene ningun track cargado", deck));
        };

        (
            deck_state.cue_previewing(),
            track.path().to_string(),
            track.duration().max(0.0),
            deck_state.cue_playback(),
            deck_state.cue_hold_origin_playback(),
            deck_state.cue_hold_return_playback(),
            deck_state.playback().max(0.0),
        )
    };

    if !previewing {
        let mixer = workspace.mixer().await;
        return Ok(mixer.get_deck(deck).cloned());
    }

    let origin = hold_origin_playback.unwrap_or(fallback_playback).max(0.0);
    let mut return_point = hold_return_playback
        .or(cue_playback)
        .unwrap_or(origin)
        .max(0.0);
    if track_duration > 0.0 {
        return_point = return_point.min(track_duration);
    }

    let should_redefine_cue =
        held_ms <= CUE_TAP_THRESHOLD_MS && (origin - return_point).abs() > CUE_REDEFINE_DELTA_SECONDS;
    let next_cue = if should_redefine_cue {
        let snapped_origin = snap_playback_to_track_beat(&app, &track_path, origin).unwrap_or(origin);
        if track_duration > 0.0 {
            snapped_origin.min(track_duration)
        } else {
            snapped_origin.max(0.0)
        }
    } else {
        return_point
    };
    let final_return = if should_redefine_cue { next_cue } else { return_point };

    let audio_engine = workspace.audio_engine();
    audio_engine.cue_release_deck(deck, final_return)?;
    let playback_now = audio_engine.playback_deck(deck).unwrap_or(final_return);

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };

    deck_state.set_playing(false);
    deck_state.set_playback(playback_now);
    deck_state.set_cue_playback(Some(next_cue));
    deck_state.clear_cue_hold_state();

    let snapshot = deck_state.clone();
    drop(mixer);
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn set_track_tempo(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    path: String,
    bpm: f64,
) -> Result<Option<f64>, String> {
    if !bpm.is_finite() || bpm < 0.0 {
        return Err(format!("BPM invalido para '{}': {}", path, bpm));
    }

    let speed = playback_speed_for_target(Path::new(&path), bpm)?;
    let deck_ids = {
        let mixer = workspace.mixer().await;
        mixer.deck_ids_for_track_path(&path)
    };

    let audio_engine = workspace.audio_engine();
    let mut playback_by_deck: Vec<(u8, f64)> = Vec::new();
    for deck_id in &deck_ids {
        if audio_engine.is_loaded(*deck_id)? {
            audio_engine.set_speed_deck(*deck_id, speed)?;
            let playback_now = audio_engine.playback_deck(*deck_id)?;
            playback_by_deck.push((*deck_id, playback_now));
        }
    }

    let mut snapshots = Vec::new();
    {
        let mut mixer = workspace.mixer_mut().await;
        for deck_id in &deck_ids {
            if let Some(deck_state) = mixer.get_deck_mut(*deck_id) {
                if let Some((_, playback_now)) =
                    playback_by_deck.iter().find(|(id, _)| id == deck_id)
                {
                    deck_state.set_playback(*playback_now);
                }
                deck_state.set_playback_rate(speed as f64);
                snapshots.push(deck_state.clone());
            }
        }
    }

    for snapshot in snapshots {
        let _ = app.emit("deck_state_changed", &snapshot);
    }

    Ok(Some(bpm))
}

#[tauri::command]
pub async fn analyze_track(app: AppHandle, path: String) -> Result<TrackAnalysisMeta, String> {
    catch_unwind(AssertUnwindSafe(|| analyze_track_async(app, path.clone())))
        .map_err(|_| format!("Panic analizando track '{}'", path))?
}

#[tauri::command]
pub async fn get_waveform_chunk(
    hash: String,
    level: u32,
    start_block: i64,
    block_count: u32,
) -> Result<Vec<u8>, String> {
    catch_unwind(AssertUnwindSafe(|| {
        get_cached_waveform_chunk(&hash, level, start_block, block_count)
    }))
    .map_err(|_| format!("Panic leyendo waveform chunk '{}' nivel {}", hash, level))?
}

#[tauri::command]
pub async fn get_beatgrid(hash: String) -> Result<BeatGrid, String> {
    catch_unwind(AssertUnwindSafe(|| get_cached_beatgrid(&hash)))
        .map_err(|_| format!("Panic leyendo beatgrid '{}'", hash))?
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

fn snap_playback_to_track_beat(app: &AppHandle, path: &str, playback: f64) -> Option<f64> {
    let meta = analyze_track_async(app.clone(), path.to_string()).ok()?;
    if meta.status != "ready" {
        return None;
    }

    let grid = get_cached_beatgrid(&meta.hash).ok()?;
    if grid.beats.is_empty() {
        return None;
    }

    Some(snap_playback_to_nearest_beat(playback, &grid.beats))
}

fn snap_playback_to_nearest_beat(playback: f64, beats: &[f32]) -> f64 {
    if beats.is_empty() {
        return playback.max(0.0);
    }

    let target = playback.max(0.0) as f32;
    let mut low = 0usize;
    let mut high = beats.len() - 1;
    while low < high {
        let mid = (low + high) / 2;
        if beats[mid] < target {
            low = mid + 1;
        } else {
            high = mid;
        }
    }

    let next = beats[low];
    let prev = if low > 0 { beats[low - 1] } else { next };
    let snapped = if (next - target).abs() < (target - prev).abs() {
        next
    } else {
        prev
    };

    snapped as f64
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

fn playback_speed_for_target(path: &Path, target_bpm: f64) -> Result<f32, String> {
    let base_bpm = analyze_track_source_tempo(path)?;
    Ok(playback_speed_ratio(base_bpm, target_bpm))
}

fn playback_speed_ratio(base_bpm: f64, target_bpm: f64) -> f32 {
    if !target_bpm.is_finite() || target_bpm < 0.0 {
        return 1.0;
    }
    if target_bpm == 0.0 {
        return 0.0;
    }
    if !base_bpm.is_finite() || base_bpm <= 0.0 {
        return 1.0;
    }

    (target_bpm / base_bpm).clamp(0.25, 4.0) as f32
}

fn sanitize_playback_rate(playback_rate: f64) -> f32 {
    if !playback_rate.is_finite() || playback_rate < 0.0 {
        return 1.0;
    }

    playback_rate.clamp(0.0, 4.0) as f32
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

    let deck_target_rate = {
        let mixer = workspace.mixer().await;
        let Some(deck_state) = mixer.get_deck(deck) else {
            return Ok(None);
        };
        let rate = deck_state.playback_rate();
        if rate.is_finite() { rate.max(0.0) } else { 1.0 }
    };

    let speed = sanitize_playback_rate(deck_target_rate);
    {
        let audio_engine = workspace.audio_engine();
        audio_engine.load_deck(deck, file_path)?;
        audio_engine.set_speed_deck(deck, speed)?;
    }

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };

    deck_state.set_track(Track::from_path(file_path));
    deck_state.set_playing(false);
    deck_state.set_playback(0.0);
    deck_state.set_playback_rate(speed as f64);
    deck_state.set_cue_playback(None);
    deck_state.clear_cue_hold_state();
    let snapshot = deck_state.clone();
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn eject_deck(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
) -> Result<Option<Deck>, String> {
    {
        let audio_engine = workspace.audio_engine();
        audio_engine.unload_deck(deck)?;
    }

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };

    deck_state.clear_track();
    deck_state.set_playing(false);
    deck_state.set_playback(0.0);
    let snapshot = deck_state.clone();
    drop(mixer);
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn play_deck(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
) -> Result<Option<Deck>, String> {
    let (track_path, deck_target_rate) = {
        let mixer = workspace.mixer().await;
        let Some(deck_state) = mixer.get_deck(deck) else {
            return Ok(None);
        };

        let Some(track) = deck_state.track() else {
            return Err(format!("El deck {} no tiene ningun track cargado", deck));
        };

        (track.path().to_string(), deck_state.playback_rate())
    };

    let speed = sanitize_playback_rate(deck_target_rate);
    {
        let audio_engine = workspace.audio_engine();
        let should_reload = !audio_engine.is_loaded(deck)? || audio_engine.is_finished(deck)?;
        if should_reload {
            audio_engine.load_deck(deck, Path::new(&track_path))?;
        }
        audio_engine.set_speed_deck(deck, speed)?;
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
    deck_state.set_playback_rate(speed as f64);
    deck_state.clear_cue_hold_state();
    let snapshot = deck_state.clone();
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn seek_deck(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
    playback: f64,
) -> Result<Option<Deck>, String> {
    if !playback.is_finite() || playback < 0.0 {
        return Err(format!(
            "Posicion de playback invalida para deck {}: {}",
            deck, playback
        ));
    }

    let (track_path, track_duration, deck_target_rate, deck_was_playing) = {
        let mixer = workspace.mixer().await;
        let Some(deck_state) = mixer.get_deck(deck) else {
            return Ok(None);
        };

        let Some(track) = deck_state.track() else {
            return Err(format!("El deck {} no tiene ningun track cargado", deck));
        };

        (
            track.path().to_string(),
            track.duration().max(0.0),
            deck_state.playback_rate(),
            deck_state.playing(),
        )
    };

    let clamped_playback = if track_duration > 0.0 {
        playback.min(track_duration)
    } else {
        playback.max(0.0)
    };
    let speed = sanitize_playback_rate(deck_target_rate);

    {
        let audio_engine = workspace.audio_engine();
        let should_reload = !audio_engine.is_loaded(deck)? || audio_engine.is_finished(deck)?;
        if should_reload {
            audio_engine.load_deck(deck, Path::new(&track_path))?;
            audio_engine.set_speed_deck(deck, speed)?;
        }
        audio_engine.seek_deck(deck, clamped_playback)?;
        if deck_was_playing {
            audio_engine.play_deck(deck)?;
        }
    }

    let playback_now = {
        let audio_engine = workspace.audio_engine();
        audio_engine.playback_deck(deck)?
    };

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };

    deck_state.set_playback(playback_now);
    deck_state.set_playback_rate(speed as f64);
    deck_state.clear_cue_hold_state();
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
    deck_state.clear_cue_hold_state();
    let snapshot = deck_state.clone();
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}
