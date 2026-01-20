use once_cell::sync::Lazy;
use std::path::PathBuf;
use std::sync::Mutex;

static SCENES_DIR_OVERRIDE: Lazy<Mutex<Option<PathBuf>>> = Lazy::new(|| Mutex::new(None));

pub fn init() -> anyhow::Result<()> {
    let _ = ensure_scenes_dir()?;
    Ok(())
}

pub fn scenes_dir() -> anyhow::Result<PathBuf> {
    ensure_scenes_dir()
}

pub fn default_scenes_dir() -> anyhow::Result<PathBuf> {
    resolve_default_scenes_dir()
}

pub fn set_scenes_dir(path: Option<String>) -> anyhow::Result<()> {
    let mut guard = SCENES_DIR_OVERRIDE
        .lock()
        .expect("SCENES_DIR_OVERRIDE lock poisoned");
    let next = match path {
        Some(value) if !value.trim().is_empty() => Some(PathBuf::from(value)),
        _ => None,
    };
    if let Some(dir) = next.as_ref() {
        std::fs::create_dir_all(dir)?;
    }
    *guard = next;
    Ok(())
}

fn ensure_scenes_dir() -> anyhow::Result<PathBuf> {
    if let Some(dir) = SCENES_DIR_OVERRIDE
        .lock()
        .expect("SCENES_DIR_OVERRIDE lock poisoned")
        .clone()
    {
        std::fs::create_dir_all(&dir)?;
        return Ok(dir);
    }
    let dir = resolve_default_scenes_dir()?;
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn resolve_default_scenes_dir() -> anyhow::Result<PathBuf> {
    let base = dirs::data_dir().ok_or_else(|| anyhow::anyhow!("No data dir available"))?;
    Ok(base.join("NevealDJ").join("lighting_scenes"))
}
