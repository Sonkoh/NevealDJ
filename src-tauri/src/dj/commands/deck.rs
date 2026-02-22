use crate::dj::analysis::{
    analyze_track_async, get_beatgrid as get_cached_beatgrid,
    get_waveform_chunk as get_cached_waveform_chunk, BeatGrid, TrackAnalysisMeta,
};
use crate::dj::deck::{Deck, HotCue};
use crate::dj::deck_modes::{store_deck_modes, DeckModes};
use crate::dj::tempo::get_track_source_tempo as analyze_track_source_tempo;
use crate::dj::track::Track;
use crate::dj::track_hotcues::{load_track_hot_cues, store_track_hot_cues};
use crate::dj::waveform::{build_waveform_with_limit, Waveform};
use crate::dj::workspace::WorkspaceHandler;
use serde::Serialize;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;
use tauri::{AppHandle, Emitter, State};

const CUE_TAP_THRESHOLD_MS: u64 = 180;
const CUE_REDEFINE_DELTA_SECONDS: f64 = 0.005;
const LOOP_MIN_BEATS: f64 = 1.0 / 64.0;
const LOOP_MAX_BEATS: f64 = 64.0;
const HOT_CUE_SLOTS: usize = 8;

#[tauri::command]
pub async fn get_deck(
    workspace: State<'_, WorkspaceHandler>,
    id: u8,
) -> Result<Option<Deck>, String> {
    let mixer = workspace.mixer().await;
    Ok(mixer.get_deck(id).cloned())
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
    let tempo = catch_unwind(AssertUnwindSafe(|| {
        analyze_track_source_tempo(Path::new(&path))
    }))
    .map_err(|_| format!("Panic analizando BPM '{}'", path))??;
    Ok(Some(tempo))
}

#[tauri::command]
pub async fn get_track_source_tempo(path: String) -> Result<Option<f64>, String> {
    let tempo = catch_unwind(AssertUnwindSafe(|| {
        analyze_track_source_tempo(Path::new(&path))
    }))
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
        return Err(format!(
            "Playback rate invalido para deck {}: {}",
            deck, playback_rate
        ));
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
pub async fn set_deck_pitch_bend(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
    bend_ratio: f64,
) -> Result<Option<Deck>, String> {
    if !bend_ratio.is_finite() || bend_ratio < 0.0 {
        return Err(format!(
            "Pitch bend invalido para deck {}: {}",
            deck, bend_ratio
        ));
    }

    let deck_target_rate = {
        let mixer = workspace.mixer().await;
        let Some(deck_state) = mixer.get_deck(deck) else {
            return Ok(None);
        };
        deck_state.playback_rate()
    };

    let speed = sanitize_playback_rate(deck_target_rate * bend_ratio.clamp(0.0, 2.0));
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
        return Err(format!("Cue invalido para deck {}: {}", deck, playback));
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
pub async fn trigger_deck_hotcue(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
    slot: u8,
) -> Result<Option<Deck>, String> {
    let slot_index = slot as usize;
    if slot_index >= HOT_CUE_SLOTS {
        return Err(format!("Hotcue invalido: {}", slot));
    }

    let (
        track_path,
        track_duration,
        deck_target_rate,
        deck_was_playing,
        deck_playback,
        loop_in_saved,
        loop_out_saved,
        loop_active,
        current_hot_cues,
        existing_hot_cue,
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
            deck_state.playback().max(0.0),
            deck_state.loop_in_playback(),
            deck_state.loop_out_playback(),
            deck_state.loop_active(),
            deck_state.hot_cues().to_vec(),
            deck_state.hot_cue(slot_index).cloned(),
        )
    };

    let speed = sanitize_playback_rate(deck_target_rate);
    let audio_engine = workspace.audio_engine();

    if let Some(hot_cue) = existing_hot_cue {
        let should_reload = !audio_engine.is_loaded(deck)? || audio_engine.is_finished(deck)?;
        if should_reload {
            audio_engine.load_deck(deck, Path::new(&track_path))?;
            audio_engine.set_speed_deck(deck, speed)?;
            audio_engine.set_loop_deck(deck, loop_in_saved, loop_out_saved, loop_active)?;
        }

        let mut next_loop_in = loop_in_saved;
        let mut next_loop_out = loop_out_saved;
        let mut next_loop_active = loop_active;

        if hot_cue.is_loop() {
            let mut loop_in = hot_cue
                .loop_in_playback()
                .unwrap_or(hot_cue.playback())
                .max(0.0);
            let mut loop_out = hot_cue.loop_out_playback().unwrap_or(loop_in).max(0.0);
            if track_duration > 0.0 {
                loop_in = loop_in.min(track_duration);
                loop_out = loop_out.min(track_duration);
            }
            if loop_out > loop_in + 1e-6 {
                next_loop_in = Some(loop_in);
                next_loop_out = Some(loop_out);
                next_loop_active = true;
                audio_engine.set_loop_deck(deck, next_loop_in, next_loop_out, next_loop_active)?;
            }
        }

        let target = if track_duration > 0.0 {
            hot_cue.playback().clamp(0.0, track_duration)
        } else {
            hot_cue.playback().max(0.0)
        };

        audio_engine.seek_deck(deck, target)?;
        if deck_was_playing {
            audio_engine.play_deck(deck)?;
        } else {
            audio_engine.pause_deck(deck)?;
        }
        let playback_now = audio_engine.playback_deck(deck).unwrap_or(target);

        let mut mixer = workspace.mixer_mut().await;
        let Some(deck_state) = mixer.get_deck_mut(deck) else {
            return Ok(None);
        };

        deck_state.set_playback(playback_now);
        deck_state.set_playback_rate(speed as f64);
        deck_state.set_cue_playback(Some(target));
        deck_state.set_loop_in_playback(next_loop_in);
        deck_state.set_loop_out_playback(next_loop_out);
        deck_state.set_loop_active(next_loop_active);
        let snapshot = deck_state.clone();
        drop(mixer);
        let _ = app.emit("deck_state_changed", &snapshot);
        return Ok(Some(snapshot));
    }

    let playback_now = if audio_engine.is_loaded(deck)? {
        audio_engine.playback_deck(deck).unwrap_or(deck_playback)
    } else {
        deck_playback
    };

    let grid = try_get_track_beatgrid(&app, &track_path);
    let snapped_playback = if let Some(grid) = grid.as_ref() {
        snap_playback_to_floor_beat(playback_now, &grid.beats)
    } else {
        playback_now.max(0.0)
    };
    let cue_playback = if track_duration > 0.0 {
        snapped_playback.clamp(0.0, track_duration)
    } else {
        snapped_playback.max(0.0)
    };

    let (loop_in_for_hotcue, loop_out_for_hotcue) = match (loop_in_saved, loop_out_saved) {
        (Some(loop_in), Some(loop_out)) if loop_active && loop_out > loop_in + 1e-6 => {
            let mut in_clamped = loop_in.max(0.0);
            let mut out_clamped = loop_out.max(0.0);
            if track_duration > 0.0 {
                in_clamped = in_clamped.min(track_duration);
                out_clamped = out_clamped.min(track_duration);
            }
            if out_clamped > in_clamped + 1e-6 {
                (Some(in_clamped), Some(out_clamped))
            } else {
                (None, None)
            }
        }
        _ => (None, None),
    };

    let mut next_hot_cues = current_hot_cues;
    next_hot_cues[slot_index] = Some(HotCue::new(
        cue_playback,
        loop_in_for_hotcue,
        loop_out_for_hotcue,
    ));

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };
    deck_state.set_playback(playback_now.max(0.0));
    deck_state.set_hot_cues(next_hot_cues.clone());
    let snapshot = deck_state.clone();
    drop(mixer);

    store_track_hot_cues(Path::new(&track_path), &next_hot_cues)?;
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
        loop_in,
        loop_out,
        loop_active,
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
            deck_state.loop_in_playback(),
            deck_state.loop_out_playback(),
            deck_state.loop_active(),
        )
    };

    let speed = sanitize_playback_rate(deck_target_rate);
    let audio_engine = workspace.audio_engine();
    let should_reload = !audio_engine.is_loaded(deck)? || audio_engine.is_finished(deck)?;
    if should_reload {
        audio_engine.load_deck(deck, Path::new(&track_path))?;
        audio_engine.set_speed_deck(deck, speed)?;
        audio_engine.set_loop_deck(deck, loop_in, loop_out, loop_active)?;
    }

    let playback_now = audio_engine.playback_deck(deck).unwrap_or(deck_playback);
    let current_playback = if track_duration > 0.0 {
        playback_now.clamp(0.0, track_duration)
    } else {
        playback_now.max(0.0)
    };
    let cue_point = if track_duration > 0.0 {
        cue_playback
            .unwrap_or(current_playback)
            .clamp(0.0, track_duration)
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

    let should_redefine_cue = held_ms <= CUE_TAP_THRESHOLD_MS
        && (origin - return_point).abs() > CUE_REDEFINE_DELTA_SECONDS;
    let next_cue = if should_redefine_cue {
        let snapped_origin =
            snap_playback_to_track_beat(&app, &track_path, origin).unwrap_or(origin);
        if track_duration > 0.0 {
            snapped_origin.min(track_duration)
        } else {
            snapped_origin.max(0.0)
        }
    } else {
        return_point
    };
    let final_return = if should_redefine_cue {
        next_cue
    } else {
        return_point
    };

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
pub async fn toggle_deck_loop_out(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
) -> Result<Option<Deck>, String> {
    let (
        track_path,
        track_duration,
        cue_playback,
        loop_in_saved,
        loop_out_saved,
        loop_active,
        loop_size_beats,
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
            track.path().to_string(),
            track.duration().max(0.0),
            deck_state.cue_playback(),
            deck_state.loop_in_playback(),
            deck_state.loop_out_playback(),
            deck_state.loop_active(),
            deck_state.loop_size_beats(),
            deck_state.playback().max(0.0),
        )
    };

    let audio_engine = workspace.audio_engine();
    let playback_now = if audio_engine.is_loaded(deck)? {
        audio_engine
            .playback_deck(deck)
            .unwrap_or(fallback_playback)
    } else {
        fallback_playback
    };

    let grid = try_get_track_beatgrid(&app, &track_path);
    let beat_duration = estimate_beat_duration_seconds(grid.as_ref()).unwrap_or(0.5);
    let mut next_in = loop_in_saved;
    let mut next_out = loop_out_saved;
    let mut next_size_beats = normalized_loop_beats(loop_size_beats);
    let fractional_size = next_size_beats < 1.0;
    let next_active;

    if loop_active {
        next_active = false;
    } else {
        let mut loop_in = cue_playback.unwrap_or(playback_now).max(0.0);
        let mut loop_out = playback_now.max(0.0);

        if let Some(grid) = grid.as_ref() {
            loop_in = snap_playback_to_nearest_beat(loop_in, &grid.beats);
            if !fractional_size {
                loop_out = snap_playback_to_nearest_beat(loop_out, &grid.beats);
            }
            if loop_out <= loop_in + 1e-6 {
                let default_span = beat_duration * normalized_loop_beats(loop_size_beats);
                if fractional_size {
                    loop_out = loop_in + default_span.max(1e-4);
                } else {
                    loop_out = next_beat_after(loop_in, &grid.beats)
                        .unwrap_or(loop_in + default_span.max(1e-4));
                }
            }
        } else if loop_out <= loop_in + 1e-6 {
            loop_out = loop_in + (beat_duration * normalized_loop_beats(loop_size_beats)).max(1e-4);
        }

        if track_duration > 0.0 {
            loop_in = loop_in.min(track_duration);
            loop_out = loop_out.min(track_duration);
        }

        if loop_out <= loop_in + 1e-6 {
            return Err("No se pudo cerrar loop: OUT debe ser mayor a IN".to_string());
        }

        let span = (loop_out - loop_in).max(0.0);
        if beat_duration > 1e-6 {
            next_size_beats = normalized_loop_beats(span / beat_duration);
        }
        next_in = Some(loop_in);
        next_out = Some(loop_out);
        next_active = true;
    }

    if audio_engine.is_loaded(deck)? {
        audio_engine.set_loop_deck(deck, next_in, next_out, next_active)?;
    }

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };
    deck_state.set_playback(playback_now);
    deck_state.set_loop_in_playback(next_in);
    deck_state.set_loop_out_playback(next_out);
    deck_state.set_loop_active(next_active);
    deck_state.set_loop_size_beats(next_size_beats);
    let snapshot = deck_state.clone();
    drop(mixer);
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn reloop_deck(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
) -> Result<Option<Deck>, String> {
    let (track_path, deck_target_rate, was_playing, loop_in, loop_out, track_duration) = {
        let mixer = workspace.mixer().await;
        let Some(deck_state) = mixer.get_deck(deck) else {
            return Ok(None);
        };
        let Some(track) = deck_state.track() else {
            return Err(format!("El deck {} no tiene ningun track cargado", deck));
        };

        (
            track.path().to_string(),
            deck_state.playback_rate(),
            deck_state.playing(),
            deck_state.loop_in_playback(),
            deck_state.loop_out_playback(),
            track.duration().max(0.0),
        )
    };

    let (mut loop_in, mut loop_out) = match (loop_in, loop_out) {
        (Some(loop_in), Some(loop_out)) if loop_out > loop_in + 1e-6 => (loop_in, loop_out),
        _ => return Err("No hay loop guardado para hacer reloop".to_string()),
    };

    if track_duration > 0.0 {
        loop_in = loop_in.min(track_duration);
        loop_out = loop_out.min(track_duration);
    }
    if loop_out <= loop_in + 1e-6 {
        return Err("Loop guardado invalido".to_string());
    }

    let speed = sanitize_playback_rate(deck_target_rate);
    let audio_engine = workspace.audio_engine();
    if !audio_engine.is_loaded(deck)? || audio_engine.is_finished(deck)? {
        audio_engine.load_deck(deck, Path::new(&track_path))?;
        audio_engine.set_speed_deck(deck, speed)?;
    }

    audio_engine.set_loop_deck(deck, Some(loop_in), Some(loop_out), true)?;
    audio_engine.seek_deck(deck, loop_in)?;
    if was_playing {
        audio_engine.play_deck(deck)?;
    } else {
        audio_engine.pause_deck(deck)?;
    }
    let playback_now = audio_engine.playback_deck(deck).unwrap_or(loop_in);

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };
    deck_state.set_playback(playback_now);
    deck_state.set_loop_in_playback(Some(loop_in));
    deck_state.set_loop_out_playback(Some(loop_out));
    deck_state.set_loop_active(true);
    let snapshot = deck_state.clone();
    drop(mixer);
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn toggle_deck_auto_loop(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
) -> Result<Option<Deck>, String> {
    let (
        track_path,
        track_duration,
        loop_active,
        loop_size_beats,
        loop_in_saved,
        loop_out_saved,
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
            track.path().to_string(),
            track.duration().max(0.0),
            deck_state.loop_active(),
            deck_state.loop_size_beats(),
            deck_state.loop_in_playback(),
            deck_state.loop_out_playback(),
            deck_state.playback().max(0.0),
        )
    };

    let audio_engine = workspace.audio_engine();
    let playback_now = if audio_engine.is_loaded(deck)? {
        audio_engine
            .playback_deck(deck)
            .unwrap_or(fallback_playback)
    } else {
        fallback_playback
    };

    let mut next_in = loop_in_saved;
    let mut next_out = loop_out_saved;
    let next_active;

    if loop_active {
        next_active = false;
    } else {
        let beats_count = normalized_loop_beats(loop_size_beats);
        let fractional_size = beats_count < 1.0;
        let grid = try_get_track_beatgrid(&app, &track_path);
        let beat_duration = estimate_beat_duration_seconds(grid.as_ref()).unwrap_or(0.5);
        let mut loop_in = if let Some(grid) = grid.as_ref() {
            snap_playback_to_floor_beat(playback_now, &grid.beats)
        } else {
            playback_now.max(0.0)
        };
        let mut loop_out = loop_in + beat_duration * beats_count;
        if let Some(grid) = grid.as_ref() {
            if !fractional_size {
                loop_out = snap_playback_to_nearest_beat(loop_out, &grid.beats);
                if loop_out <= loop_in + 1e-6 {
                    loop_out = next_beat_after(loop_in, &grid.beats)
                        .unwrap_or(loop_in + beat_duration.max(1e-4));
                }
            }
        }

        if track_duration > 0.0 {
            loop_in = loop_in.min(track_duration);
            loop_out = loop_out.min(track_duration);
        }
        if loop_out <= loop_in + 1e-6 {
            return Err("No se pudo crear auto loop en la posicion actual".to_string());
        }
        next_in = Some(loop_in);
        next_out = Some(loop_out);
        next_active = true;
    }

    if audio_engine.is_loaded(deck)? {
        audio_engine.set_loop_deck(deck, next_in, next_out, next_active)?;
    }

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };
    deck_state.set_playback(playback_now);
    deck_state.set_loop_in_playback(next_in);
    deck_state.set_loop_out_playback(next_out);
    deck_state.set_loop_active(next_active);
    let snapshot = deck_state.clone();
    drop(mixer);
    let _ = app.emit("deck_state_changed", &snapshot);
    Ok(Some(snapshot))
}

#[tauri::command]
pub async fn scale_deck_loop_size(
    app: AppHandle,
    workspace: State<'_, WorkspaceHandler>,
    deck: u8,
    direction: i8,
) -> Result<Option<Deck>, String> {
    let (
        track_path,
        track_duration,
        old_size_beats,
        loop_active,
        loop_in_saved,
        loop_out_saved,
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
            track.path().to_string(),
            track.duration().max(0.0),
            deck_state.loop_size_beats(),
            deck_state.loop_active(),
            deck_state.loop_in_playback(),
            deck_state.loop_out_playback(),
            deck_state.playback().max(0.0),
        )
    };

    let factor = if direction < 0 { 0.5 } else { 2.0 };
    let new_size_beats = normalized_loop_beats(old_size_beats * factor);
    let mut next_in = loop_in_saved;
    let mut next_out = loop_out_saved;

    let audio_engine = workspace.audio_engine();
    let playback_now = if audio_engine.is_loaded(deck)? {
        audio_engine
            .playback_deck(deck)
            .unwrap_or(fallback_playback)
    } else {
        fallback_playback
    };

    if loop_active {
        let loop_in = next_in.unwrap_or(playback_now.max(0.0));
        let existing_span = if let Some(loop_out) = next_out {
            (loop_out - loop_in).max(0.0)
        } else {
            0.0
        };
        let grid = try_get_track_beatgrid(&app, &track_path);
        let beat_duration = estimate_beat_duration_seconds(grid.as_ref())
            .or_else(|| {
                let old_size = normalized_loop_beats(old_size_beats);
                if old_size > 0.0 && existing_span > 0.0 {
                    Some(existing_span / old_size)
                } else {
                    None
                }
            })
            .unwrap_or(0.5);

        let mut loop_out = loop_in + beat_duration * new_size_beats;
        let fractional_size = new_size_beats < 1.0;
        if let Some(grid) = grid.as_ref() {
            if !fractional_size {
                loop_out = snap_playback_to_nearest_beat(loop_out, &grid.beats);
                if loop_out <= loop_in + 1e-6 {
                    loop_out = next_beat_after(loop_in, &grid.beats)
                        .unwrap_or(loop_in + beat_duration.max(1e-4));
                }
            }
        }
        if track_duration > 0.0 {
            loop_out = loop_out.min(track_duration);
        }
        if loop_out <= loop_in + 1e-6 {
            loop_out = (loop_in + (beat_duration * new_size_beats).max(1e-4))
                .min(track_duration.max(loop_in + 1e-4));
        }

        next_in = Some(loop_in);
        next_out = Some(loop_out);
    }

    if audio_engine.is_loaded(deck)? {
        audio_engine.set_loop_deck(deck, next_in, next_out, loop_active)?;
    }

    let mut mixer = workspace.mixer_mut().await;
    let Some(deck_state) = mixer.get_deck_mut(deck) else {
        return Ok(None);
    };
    deck_state.set_playback(playback_now);
    deck_state.set_loop_size_beats(new_size_beats);
    deck_state.set_loop_in_playback(next_in);
    deck_state.set_loop_out_playback(next_out);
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
    let grid = try_get_track_beatgrid(app, path)?;
    if grid.beats.is_empty() {
        return None;
    }

    Some(snap_playback_to_nearest_beat(playback, &grid.beats))
}

fn try_get_track_beatgrid(app: &AppHandle, path: &str) -> Option<BeatGrid> {
    let meta = analyze_track_async(app.clone(), path.to_string()).ok()?;
    if meta.status != "ready" {
        return None;
    }
    get_cached_beatgrid(&meta.hash).ok()
}

fn estimate_beat_duration_seconds(grid: Option<&BeatGrid>) -> Option<f64> {
    let grid = grid?;
    if grid.beats.len() >= 2 {
        let mut sum = 0.0_f64;
        let mut count = 0usize;
        for window in grid.beats.windows(2).take(16) {
            let diff = (window[1] - window[0]) as f64;
            if diff > 1e-6 {
                sum += diff;
                count += 1;
            }
        }
        if count > 0 {
            return Some(sum / count as f64);
        }
    }
    if grid.bpm.is_finite() && grid.bpm > 0.0 {
        return Some(60.0 / grid.bpm as f64);
    }
    None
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

fn snap_playback_to_floor_beat(playback: f64, beats: &[f32]) -> f64 {
    if beats.is_empty() {
        return playback.max(0.0);
    }

    let target = playback.max(0.0) as f32;
    let mut low = 0usize;
    let mut high = beats.len() - 1;
    while low < high {
        let mid = (low + high + 1) / 2;
        if beats[mid] <= target {
            low = mid;
        } else {
            high = mid.saturating_sub(1);
        }
    }
    let beat = beats[low];
    if beat <= target {
        beat as f64
    } else {
        beats[0] as f64
    }
}

fn next_beat_after(playback: f64, beats: &[f32]) -> Option<f64> {
    if beats.is_empty() {
        return None;
    }

    let target = playback as f32;
    let mut low = 0usize;
    let mut high = beats.len();
    while low < high {
        let mid = (low + high) / 2;
        if beats[mid] <= target {
            low = mid + 1;
        } else {
            high = mid;
        }
    }
    beats.get(low).copied().map(|value| value as f64)
}

fn normalized_loop_beats(beats: f64) -> f64 {
    if !beats.is_finite() {
        return 4.0;
    }
    beats.clamp(LOOP_MIN_BEATS, LOOP_MAX_BEATS)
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

    let stored_hot_cues = load_track_hot_cues(file_path);

    let deck_target_rate = {
        let mixer = workspace.mixer().await;
        let Some(deck_state) = mixer.get_deck(deck) else {
            return Ok(None);
        };
        let rate = deck_state.playback_rate();
        if rate.is_finite() {
            rate.max(0.0)
        } else {
            1.0
        }
    };

    let speed = sanitize_playback_rate(deck_target_rate);
    {
        let audio_engine = workspace.audio_engine();
        audio_engine.load_deck(deck, file_path)?;
        audio_engine.set_speed_deck(deck, speed)?;
        audio_engine.set_loop_deck(deck, None, None, false)?;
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
    deck_state.set_loop_in_playback(None);
    deck_state.set_loop_out_playback(None);
    deck_state.set_loop_active(false);
    deck_state.clear_cue_hold_state();
    deck_state.set_hot_cues(stored_hot_cues);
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
    let (track_path, deck_target_rate, loop_in, loop_out, loop_active) = {
        let mixer = workspace.mixer().await;
        let Some(deck_state) = mixer.get_deck(deck) else {
            return Ok(None);
        };

        let Some(track) = deck_state.track() else {
            return Err(format!("El deck {} no tiene ningun track cargado", deck));
        };

        (
            track.path().to_string(),
            deck_state.playback_rate(),
            deck_state.loop_in_playback(),
            deck_state.loop_out_playback(),
            deck_state.loop_active(),
        )
    };

    let speed = sanitize_playback_rate(deck_target_rate);
    {
        let audio_engine = workspace.audio_engine();
        let should_reload = !audio_engine.is_loaded(deck)? || audio_engine.is_finished(deck)?;
        if should_reload {
            audio_engine.load_deck(deck, Path::new(&track_path))?;
        }
        audio_engine.set_speed_deck(deck, speed)?;
        audio_engine.set_loop_deck(deck, loop_in, loop_out, loop_active)?;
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

    let (
        track_path,
        track_duration,
        deck_target_rate,
        deck_was_playing,
        loop_in,
        loop_out,
        loop_active,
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
            deck_state.loop_in_playback(),
            deck_state.loop_out_playback(),
            deck_state.loop_active(),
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
            audio_engine.set_loop_deck(deck, loop_in, loop_out, loop_active)?;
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
