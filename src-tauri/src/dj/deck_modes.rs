use crate::dj::cache_path::cache_subdir;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::ErrorKind;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

const DECK_MODES_VERSION: u8 = 1;
const CONFIG_CACHE_DIR: &str = "config";
const DECK_MODES_FILE: &str = "deck_modes.json";
static DECK_MODES_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

#[derive(Clone, Copy, Debug, Default)]
pub struct DeckModes {
    pub vinyl: bool,
    pub slip: bool,
}

#[derive(Serialize, Deserialize)]
struct DeckModesFile {
    v: u8,
    decks: HashMap<u8, DeckModesData>,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
struct DeckModesData {
    vinyl: bool,
    slip: bool,
}

impl Default for DeckModesFile {
    fn default() -> Self {
        Self {
            v: DECK_MODES_VERSION,
            decks: HashMap::new(),
        }
    }
}

pub fn load_deck_modes(deck: u8) -> DeckModes {
    let lock = DECK_MODES_LOCK.get_or_init(|| Mutex::new(()));
    let Ok(_guard) = lock.lock() else {
        return DeckModes::default();
    };

    let Ok(settings) = read_deck_modes_locked() else {
        return DeckModes::default();
    };

    settings
        .decks
        .get(&deck)
        .map(|data| DeckModes {
            vinyl: data.vinyl,
            slip: data.slip,
        })
        .unwrap_or_default()
}

pub fn store_deck_modes(deck: u8, modes: DeckModes) -> Result<(), String> {
    let lock = DECK_MODES_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock
        .lock()
        .map_err(|_| "No se pudo bloquear config de deck modes".to_string())?;

    let mut settings = read_deck_modes_locked()?;
    settings.decks.insert(
        deck,
        DeckModesData {
            vinyl: modes.vinyl,
            slip: modes.slip,
        },
    );
    write_deck_modes_locked(&settings)
}

fn read_deck_modes_locked() -> Result<DeckModesFile, String> {
    let path = deck_modes_path()?;
    let payload = match std::fs::read_to_string(&path) {
        Ok(content) => content,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(DeckModesFile::default()),
        Err(err) => {
            return Err(format!(
                "No se pudo leer config de deck modes '{}': {}",
                path.display(),
                err
            ))
        }
    };

    let settings: DeckModesFile = serde_json::from_str(&payload).unwrap_or_default();
    if settings.v != DECK_MODES_VERSION {
        return Ok(DeckModesFile::default());
    }

    Ok(settings)
}

fn write_deck_modes_locked(settings: &DeckModesFile) -> Result<(), String> {
    let path = deck_modes_path()?;
    let payload = serde_json::to_string(settings)
        .map_err(|err| format!("No se pudo serializar config de deck modes: {}", err))?;
    std::fs::write(&path, payload).map_err(|err| {
        format!(
            "No se pudo guardar config de deck modes '{}': {}",
            path.display(),
            err
        )
    })
}

fn deck_modes_path() -> Result<PathBuf, String> {
    Ok(cache_subdir(CONFIG_CACHE_DIR)?.join(DECK_MODES_FILE))
}
