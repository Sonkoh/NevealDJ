use tauri::State;
use serde::Serialize;
use crate::dj::deck::Deck;
use crate::dj::track::Track;
use crate::dj::workspace::WorkspaceHandler;
use std::path::Path;

#[tauri::command]
pub async fn get_deck(workspace: State<'_, WorkspaceHandler>, id: u8) -> Result<Option<Deck>, String> {
    Ok(workspace.mixer().await.get_deck(id).cloned())
}

#[derive(Serialize)]
pub struct Folder {
    name: String,
    path: String
}

#[tauri::command]
pub async fn get_browser(path: String) -> Result<Vec<Folder>, String> {
    let entries = std::fs::read_dir(&path)
        .map_err(|err| format!("No se pudo leer el path '{}': {}", path, err))?;

    let mut folders = Vec::new();

    for entry in entries {
        let entry = entry.map_err(|err| format!("No se pudo leer una entrada de '{}': {}", path, err))?;
        let file_type = entry
            .file_type()
            .map_err(|err| format!("No se pudo obtener el tipo de entrada en '{}': {}", path, err))?;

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
        let entry = entry.map_err(|err| format!("No se pudo leer una entrada de '{}': {}", path, err))?;
        let file_type = entry
            .file_type()
            .map_err(|err| format!("No se pudo obtener el tipo de entrada en '{}': {}", path, err))?;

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
