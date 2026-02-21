use std::path::PathBuf;

const CACHE_DIR_NAME: &str = "cache";
const APP_CACHE_FOLDER_WINDOWS: &str = "NevealDJ";
const APP_CACHE_FOLDER_UNIX: &str = "neveal";

pub fn cache_root_dir() -> Result<PathBuf, String> {
    let root = resolve_cache_root().join(CACHE_DIR_NAME);
    std::fs::create_dir_all(&root)
        .map_err(|err| format!("No se pudo crear cache dir '{}': {}", root.display(), err))?;
    Ok(root)
}

pub fn cache_subdir(name: &str) -> Result<PathBuf, String> {
    let dir = cache_root_dir()?.join(name);
    std::fs::create_dir_all(&dir)
        .map_err(|err| format!("No se pudo crear cache dir '{}': {}", dir.display(), err))?;
    Ok(dir)
}

fn resolve_cache_root() -> PathBuf {
    if let Some(path) = std::env::var_os("NEVEAL_CACHE_DIR") {
        return PathBuf::from(path);
    }

    if cfg!(target_os = "windows") {
        if let Some(path) = std::env::var_os("LOCALAPPDATA") {
            return PathBuf::from(path).join(APP_CACHE_FOLDER_WINDOWS);
        }
        if let Some(path) = std::env::var_os("APPDATA") {
            return PathBuf::from(path).join(APP_CACHE_FOLDER_WINDOWS);
        }
    }

    if let Some(path) = std::env::var_os("XDG_CACHE_HOME") {
        return PathBuf::from(path).join(APP_CACHE_FOLDER_UNIX);
    }
    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home)
            .join(".cache")
            .join(APP_CACHE_FOLDER_UNIX);
    }

    std::env::temp_dir().join(APP_CACHE_FOLDER_UNIX)
}
