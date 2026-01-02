use crate::device_defs;
use crate::engine;
use crate::{LightingDevice, Scene, SceneCue, SceneMeta};
use anyhow::Context;
use chrono::Utc;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[derive(Serialize, Deserialize, Clone)]
struct SceneFile {
    name: String,
    #[serde(default = "now_iso", alias = "createdAt")]
    created_at: String,
    #[serde(default, alias = "layoutUnit")]
    layout_unit: Option<String>,
    #[serde(default, rename = "cue_smooth_ms", alias = "cueSmoothMs", alias = "cueSmooth")]
    cue_smooth_ms: Option<u32>,
    #[serde(default = "default_device_index", alias = "nextDeviceIndex")]
    next_device_index: u32,
    #[serde(default, rename = "device_types", alias = "deviceTypes")]
    device_types: Vec<crate::SceneDeviceType>,
    #[serde(default, rename = "device_folders", alias = "deviceFolders")]
    device_folders: Vec<crate::SceneDeviceFolder>,
    #[serde(default, alias = "fixtures")]
    devices: Vec<LightingDevice>,
    #[serde(default)]
    cues: Vec<SceneCue>,
    #[serde(default, rename = "decorations", alias = "trusses")]
    trusses: Vec<crate::TrussLayout>,
}

#[derive(Serialize, Deserialize, Default)]
struct StateFile {
    active_scene: Option<String>,
}

const WRITE_THROTTLE: Duration = Duration::from_secs(30);
const MAX_HISTORY: usize = 50;

struct CachedScene {
    scene: SceneFile,
    dirty: bool,
    last_write: Option<Instant>,
    history: Vec<SceneFile>,
}

struct SceneCache {
    scenes: HashMap<String, CachedScene>,
    flush_scheduled: bool,
}

impl Default for SceneCache {
    fn default() -> Self {
        Self {
            scenes: HashMap::new(),
            flush_scheduled: false,
        }
    }
}

static SCENE_CACHE: Lazy<Mutex<SceneCache>> = Lazy::new(|| Mutex::new(SceneCache::default()));

pub fn scenes_dir() -> anyhow::Result<PathBuf> {
    engine::scenes_dir()
}

pub fn list_scenes() -> anyhow::Result<Vec<SceneMeta>> {
    let dir = scenes_dir()?;
    let entries = fs::read_dir(&dir)
        .with_context(|| format!("Reading scenes dir {}", dir.display()))?;
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    for entry in entries {
        if let Ok(entry) = entry {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let normalized = match ensure_scene_extension(&path) {
                Ok(next) => next,
                Err(err) => {
                    eprintln!(
                        "[lighting_engine] Failed to normalize scene {}: {}",
                        path.display(),
                        err
                    );
                    continue;
                }
            };
            if normalized
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| !s.eq_ignore_ascii_case("nveal"))
                .unwrap_or(true)
            {
                continue;
            }
            let cache_key = normalized.to_string_lossy().to_string();
            if !seen.insert(cache_key) {
                continue;
            }
            let file_name = normalized
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or_default()
                .to_string();
            let name = normalized
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("scene")
                .to_string();
            items.push(SceneMeta {
                name,
                file_name,
                path: normalized.to_string_lossy().to_string(),
            });
        }
    }
    items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(items)
}

pub fn create_scene(name: String) -> anyhow::Result<SceneMeta> {
    let dir = scenes_dir()?;
    let safe_name = sanitize_name(&name);
    let timestamp = Utc::now().to_rfc3339();
    let file_name = format!("{}-{}.nveal", safe_name, timestamp.replace(':', "-"));
    let path = dir.join(&file_name);

    let scene = SceneFile {
        name: name.clone(),
        created_at: timestamp.clone(),
        layout_unit: Some("px".to_string()),
        cue_smooth_ms: Some(0),
        next_device_index: default_device_index(),
        device_types: Vec::new(),
        device_folders: Vec::new(),
        devices: Vec::new(),
        cues: Vec::new(),
        trusses: Vec::new(),
    };
    persist_scene_file(&path, &scene)?;
    {
        let mut cache = SCENE_CACHE.lock().unwrap();
        cache.scenes.insert(
            scene_cache_key(&path),
            CachedScene {
                scene,
                dirty: false,
                last_write: Some(Instant::now()),
                history: Vec::new(),
            },
        );
    }

    let meta = SceneMeta {
        name,
        file_name,
        path: path.to_string_lossy().to_string(),
    };
    Ok(meta)
}

pub fn read_scene(path: Option<String>) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    let mut cache = SCENE_CACHE.lock().unwrap();
    let entry = ensure_cached_scene(&mut cache, &resolved)?;
    Ok(build_scene(&resolved, &entry.scene))
}

pub fn set_active_scene(path: String) -> anyhow::Result<SceneMeta> {
    let resolved = resolve_scene_path(Some(path.clone()))?;
    let file_name = resolved
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_string();
    let name = resolved
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("scene")
        .to_string();
    let meta = SceneMeta {
        name,
        file_name,
        path: resolved.to_string_lossy().to_string(),
    };
    persist_active_scene(Some(meta.path.clone()))?;
    Ok(meta)
}

pub fn get_active_scene() -> anyhow::Result<Option<SceneMeta>> {
    let state = read_state()?;
    if let Some(path) = state.active_scene {
        let active_path = path.clone();
        let resolved = PathBuf::from(path);
        let normalized = ensure_scene_extension(&resolved).unwrap_or(resolved);
        if normalized.exists() {
            let file_name = normalized
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or_default()
                .to_string();
            let name = normalized
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("scene")
                .to_string();
            let meta = SceneMeta {
                name,
                file_name,
                path: normalized.to_string_lossy().to_string(),
            };
            if meta.path != active_path {
                let _ = persist_active_scene(Some(meta.path.clone()));
            }
            return Ok(Some(meta));
        }
    }
    Ok(None)
}

pub fn create_device_template() -> anyhow::Result<LightingDevice> {
    Ok(LightingDevice {
        id: format!("device-{}", now_millis()),
        name: "Device".to_string(),
        children: None,
        enabled: Some(true),
        device_type: None,
        device_type_id: None,
        x: 50.0,
        y: 50.0,
        rotation: None,
        beam_height: None,
        folder_id: None,
        channels: None,
        assigned_channel: Some(0),
        position: None,
    })
}

pub fn add_device_to_scene(
    path: Option<String>,
    device_type: Option<String>,
    device_type_id: Option<String>,
) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    update_scene_with(&resolved, |parsed| {
        let mut device = create_device_template()?;
        let next_index = parsed.next_device_index;
        device.name = format!("DMX_{}", next_index);
        let trimmed_id = device_type_id
            .as_ref()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty());
        if let Some(id) = trimmed_id {
            device.device_type_id = Some(id.to_string());
        } else if let Some(raw_type) = device_type.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
            if let Some(entry) = parsed
                .device_types
                .iter()
                .find(|entry| entry.device.eq_ignore_ascii_case(raw_type))
            {
                if !entry.id.trim().is_empty() {
                    device.device_type_id = Some(entry.id.trim().to_string());
                }
            }
        }
        device.position = Some(parsed.devices.len() as u32);
        parsed.devices.push(device);
        parsed.next_device_index = next_index.saturating_add(1);
        Ok(())
    })
}

pub fn delete_device_from_scene(path: Option<String>, device_id: String) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    update_scene_with(&resolved, |parsed| {
        let before = parsed.devices.len();
        parsed.devices.retain(|d| d.id != device_id);
        if parsed.devices.len() == before {
            anyhow::bail!("Device {} not found in scene", device_id);
        }
        parsed.cues.retain_mut(|cue| {
            cue.channels.retain_mut(|channel| {
                if channel.device_ids.is_empty() {
                    return true;
                }
                channel.device_ids.retain(|id| id != &device_id);
                !channel.device_ids.is_empty()
            });
            !(cue.channels.is_empty() && cue.dmx.is_empty())
        });
        Ok(())
    })
}

pub fn set_device_channel(
    path: Option<String>,
    device_id: String,
    channel: Option<u32>,
) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    update_scene_with(&resolved, |parsed| {
        let mut found = false;
        for dev in parsed.devices.iter_mut() {
            if dev.id == device_id {
                dev.assigned_channel = channel;
                found = true;
                break;
            }
        }
        if !found {
            anyhow::bail!("Device {} not found in scene", device_id);
        }
        Ok(())
    })
}

pub fn set_device_meta(
    path: Option<String>,
    device_id: String,
    name: Option<String>,
    enabled: Option<bool>,
    device_type: Option<String>,
    device_type_id: Option<String>,
    _channels: Option<Vec<crate::DeviceChannel>>,
    x: Option<f64>,
    y: Option<f64>,
    rotation: Option<f64>,
    beam_height: Option<f64>,
    folder_id: Option<String>,
) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    update_scene_with(&resolved, |parsed| {
        let mut found = false;
        for dev in parsed.devices.iter_mut() {
            if dev.id == device_id {
                if let Some(n) = name.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
                    dev.name = n.to_string();
                }
                if let Some(flag) = enabled {
                    dev.enabled = Some(flag);
                }
                if let Some(id) = device_type_id
                    .as_ref()
                    .map(|s| s.trim())
                    .filter(|s| !s.is_empty())
                {
                    dev.device_type_id = Some(id.to_string());
                } else if let Some(raw_type) = device_type
                    .as_ref()
                    .map(|s| s.trim())
                    .filter(|s| !s.is_empty())
                {
                    if let Some(entry) = parsed
                        .device_types
                        .iter()
                        .find(|entry| entry.device.eq_ignore_ascii_case(raw_type))
                    {
                        if !entry.id.trim().is_empty() {
                            dev.device_type_id = Some(entry.id.trim().to_string());
                        }
                    }
                }
                if let Some(nx) = x {
                    dev.x = nx;
                }
                if let Some(ny) = y {
                    dev.y = ny;
                }
                if let Some(rot) = rotation {
                    if rot.is_finite() {
                        dev.rotation = Some(rot);
                    }
                }
                if let Some(height) = beam_height {
                    if height.is_finite() {
                        dev.beam_height = Some(height);
                    }
                }
                if let Some(folder) = folder_id.as_ref() {
                    let trimmed = folder.trim();
                    if trimmed.is_empty() {
                        dev.folder_id = None;
                    } else {
                        dev.folder_id = Some(trimmed.to_string());
                    }
                }
                found = true;
                break;
            }
        }
        if !found {
            anyhow::bail!("Device {} not found in scene", device_id);
        }
        Ok(())
    })
}

pub fn set_device_types(
    path: Option<String>,
    device_types: Vec<crate::SceneDeviceType>,
) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    update_scene_with(&resolved, |parsed| {
        parsed.device_types = device_types;
        Ok(())
    })
}

pub fn set_trusses(
    path: Option<String>,
    trusses: Vec<crate::TrussLayout>,
) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    update_scene_with(&resolved, |parsed| {
        parsed.trusses = trusses;
        Ok(())
    })
}

pub fn set_device_folders(
    path: Option<String>,
    folders: Vec<crate::SceneDeviceFolder>,
) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    update_scene_with(&resolved, |parsed| {
        parsed.device_folders = folders;
        Ok(())
    })
}

pub fn set_scene_layout_unit(path: Option<String>, unit: String) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    let normalized = unit.trim().to_lowercase();
    if normalized.is_empty() {
        anyhow::bail!("Layout unit is required");
    }
    if normalized != "px" && normalized != "percent" {
        anyhow::bail!("Unsupported layout unit {}", normalized);
    }
    update_scene_with(&resolved, |parsed| {
        parsed.layout_unit = Some(normalized.clone());
        Ok(())
    })
}

pub fn set_scene_cues(
    path: Option<String>,
    cues: Vec<SceneCue>,
    cue_smooth_ms: Option<u32>,
) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    update_scene_with(&resolved, |parsed| {
        parsed.cues = cues;
        if let Some(ms) = cue_smooth_ms {
            parsed.cue_smooth_ms = Some(ms);
        }
        Ok(())
    })
}

pub fn undo_scene(path: Option<String>) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    let mut cache = SCENE_CACHE.lock().unwrap();
    let scene = {
        let entry = ensure_cached_scene(&mut cache, &resolved)?;
        if let Some(previous) = entry.history.pop() {
            entry.scene = previous;
            entry.dirty = true;
            entry.last_write = None;
        } else {
            return Ok(build_scene(&resolved, &entry.scene));
        }
        build_scene(&resolved, &entry.scene)
    };
    maybe_flush_scene(&mut cache, &resolved)?;
    Ok(scene)
}

pub fn flush_scene_writes() -> anyhow::Result<()> {
    let mut cache = SCENE_CACHE.lock().unwrap();
    let now = Instant::now();
    let mut first_error: Option<anyhow::Error> = None;
    for (path, entry) in cache.scenes.iter_mut() {
        if !entry.dirty {
            continue;
        }
        let path_buf = PathBuf::from(path);
        if let Err(err) = persist_scene_file(&path_buf, &entry.scene) {
            if first_error.is_none() {
                first_error = Some(err);
            }
            entry.dirty = true;
        } else {
            entry.dirty = false;
            entry.last_write = Some(now);
        }
    }
    cache.flush_scheduled = false;
    if let Some(err) = first_error {
        return Err(err);
    }
    Ok(())
}

fn scene_cache_key(path: &Path) -> String {
    path.to_string_lossy().to_string()
}

fn load_scene_file(path: &Path) -> anyhow::Result<SceneFile> {
    let raw = fs::read_to_string(path)
        .with_context(|| format!("Reading scene {}", path.display()))?;
    if raw.trim().is_empty() {
        let fallback_name = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("scene")
            .to_string();
        return Ok(SceneFile {
            name: fallback_name,
            created_at: now_iso(),
            layout_unit: Some("px".to_string()),
            cue_smooth_ms: Some(0),
            next_device_index: default_device_index(),
            device_types: Vec::new(),
            device_folders: Vec::new(),
            devices: Vec::new(),
            cues: Vec::new(),
            trusses: Vec::new(),
        });
    }
    let parsed: SceneFile = serde_json::from_str(&raw)?;
    Ok(parsed)
}

fn build_scene(path: &Path, parsed: &SceneFile) -> Scene {
    let devices = normalize_devices(parsed.devices.clone(), &parsed.device_types);
    let created_at = if parsed.created_at.trim().is_empty() {
        now_iso()
    } else {
        parsed.created_at.clone()
    };
    Scene {
        name: parsed.name.clone(),
        created_at,
        layout_unit: parsed.layout_unit.clone(),
        cue_smooth_ms: parsed.cue_smooth_ms,
        device_types: parsed.device_types.clone(),
        devices,
        cues: parsed.cues.clone(),
        trusses: parsed.trusses.clone(),
        device_folders: parsed.device_folders.clone(),
        path: path.to_string_lossy().to_string(),
    }
}

fn persist_scene_file(path: &Path, parsed: &SceneFile) -> anyhow::Result<()> {
    let payload = serde_json::to_string_pretty(parsed)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, payload)?;
    persist_active_scene(Some(path.to_string_lossy().to_string()))?;
    Ok(())
}

fn ensure_cached_scene<'a>(
    cache: &'a mut SceneCache,
    path: &Path,
) -> anyhow::Result<&'a mut CachedScene> {
    let key = scene_cache_key(path);
    if !cache.scenes.contains_key(&key) {
        let parsed = load_scene_file(path)?;
        cache.scenes.insert(
            key.clone(),
            CachedScene {
                scene: parsed,
                dirty: false,
                last_write: None,
                history: Vec::new(),
            },
        );
    }
    Ok(cache
        .scenes
        .get_mut(&key)
        .expect("scene cache entry missing"))
}

fn update_scene_with<F>(resolved: &Path, mutator: F) -> anyhow::Result<Scene>
where
    F: FnOnce(&mut SceneFile) -> anyhow::Result<()>,
{
    let mut cache = SCENE_CACHE.lock().unwrap();
    {
        let entry = ensure_cached_scene(&mut cache, resolved)?;
        let previous = entry.scene.clone();
        mutator(&mut entry.scene)?;
        entry.history.push(previous);
        if entry.history.len() > MAX_HISTORY {
            entry.history.remove(0);
        }
    }
    let scene = {
        let entry = ensure_cached_scene(&mut cache, resolved)?;
        build_scene(resolved, &entry.scene)
    };
    maybe_flush_scene(&mut cache, resolved)?;
    Ok(scene)
}

fn maybe_flush_scene(cache: &mut SceneCache, path: &Path) -> anyhow::Result<()> {
    let key = scene_cache_key(path);
    let should_schedule = {
        let entry = cache
            .scenes
            .get_mut(&key)
            .ok_or_else(|| anyhow::anyhow!("Scene cache missing for {}", key))?;
        let now = Instant::now();
        let should_write = entry
            .last_write
            .map(|last| now.duration_since(last) >= WRITE_THROTTLE)
            .unwrap_or(true);
        if should_write {
            persist_scene_file(path, &entry.scene)?;
            entry.last_write = Some(now);
            entry.dirty = false;
            false
        } else {
            entry.dirty = true;
            true
        }
    };
    if should_schedule {
        schedule_flush_if_needed(cache);
    }
    Ok(())
}

fn schedule_flush_if_needed(cache: &mut SceneCache) {
    if cache.flush_scheduled {
        return;
    }
    let now = Instant::now();
    if next_flush_delay(cache, now).is_none() {
        return;
    }
    cache.flush_scheduled = true;
    thread::spawn(move || flush_worker());
}

fn flush_worker() {
    loop {
        let delay = {
            let mut cache = SCENE_CACHE.lock().unwrap();
            let now = Instant::now();
            match next_flush_delay(&cache, now) {
                Some(delay) => delay,
                None => {
                    cache.flush_scheduled = false;
                    return;
                }
            }
        };
        if !delay.is_zero() {
            thread::sleep(delay);
        }
        flush_due_scenes();
    }
}

fn next_flush_delay(cache: &SceneCache, now: Instant) -> Option<Duration> {
    let mut next_due: Option<Instant> = None;
    for entry in cache.scenes.values() {
        if !entry.dirty {
            continue;
        }
        let due = entry
            .last_write
            .map(|last| last + WRITE_THROTTLE)
            .unwrap_or(now);
        next_due = Some(match next_due {
            Some(existing) if existing <= due => existing,
            _ => due,
        });
    }
    match next_due {
        None => None,
        Some(due) => {
            if due <= now {
                Some(Duration::from_secs(0))
            } else {
                Some(due.duration_since(now))
            }
        }
    }
}

fn flush_due_scenes() {
    let mut cache = SCENE_CACHE.lock().unwrap();
    let now = Instant::now();
    let keys: Vec<String> = cache.scenes.keys().cloned().collect();
    for key in keys {
        let Some(entry) = cache.scenes.get_mut(&key) else {
            continue;
        };
        if !entry.dirty {
            continue;
        }
        let due = entry
            .last_write
            .map(|last| last + WRITE_THROTTLE)
            .unwrap_or(now);
        if due > now {
            continue;
        }
        let path = PathBuf::from(&key);
        if let Err(err) = persist_scene_file(&path, &entry.scene) {
            eprintln!("[lighting_engine] Failed to persist scene {}: {}", key, err);
            entry.dirty = true;
        } else {
            entry.dirty = false;
            entry.last_write = Some(now);
        }
    }
}

fn resolve_scene_path(path: Option<String>) -> anyhow::Result<PathBuf> {
    if let Some(p) = path {
        let candidate = PathBuf::from(p.clone());
        let resolved = if candidate.is_absolute() {
            candidate
        } else {
            scenes_dir()?.join(candidate)
        };
        return ensure_scene_extension(&resolved);
    }
    let state = read_state()?;
    if let Some(active) = state.active_scene {
        let resolved = PathBuf::from(active);
        let normalized = ensure_scene_extension(&resolved)?;
        if normalized.to_string_lossy() != resolved.to_string_lossy() {
            let _ = persist_active_scene(Some(normalized.to_string_lossy().to_string()));
        }
        return Ok(normalized);
    }
    Err(anyhow::anyhow!("No scene path provided or active scene set"))
}

fn sanitize_name(name: &str) -> String {
    let trimmed = name.trim();
    let replaced = trimmed
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '-' })
        .collect::<String>();
    let cleaned = replaced.trim_matches('-');
    if cleaned.is_empty() {
        "scene".to_string()
    } else {
        cleaned.to_lowercase()
    }
}

fn ensure_scene_extension(path: &Path) -> anyhow::Result<PathBuf> {
    let normalized = normalize_scene_path(path);
    if normalized == path {
        return Ok(path.to_path_buf());
    }
    if normalized.exists() {
        return Ok(normalized);
    }
    if path.exists() {
        fs::rename(path, &normalized).with_context(|| {
            format!(
                "Renaming scene {} to {}",
                path.display(),
                normalized.display()
            )
        })?;
    }
    Ok(normalized)
}

fn normalize_scene_path(path: &Path) -> PathBuf {
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    let lower = file_name.to_ascii_lowercase();
    if lower.ends_with(".nveal") {
        return path.to_path_buf();
    }
    if lower.ends_with(".nveal.json") {
        let base = &file_name[..file_name.len().saturating_sub(5)];
        return path.with_file_name(base);
    }
    if lower.ends_with(".nval.json") {
        let base = &file_name[..file_name.len().saturating_sub(10)];
        return path.with_file_name(format!("{}.nveal", base));
    }
    if lower.ends_with(".nval") {
        let base = &file_name[..file_name.len().saturating_sub(5)];
        return path.with_file_name(format!("{}.nveal", base));
    }
    if lower.ends_with(".json") {
        let base = &file_name[..file_name.len().saturating_sub(5)];
        return path.with_file_name(format!("{}.nveal", base));
    }
    path.to_path_buf()
}

fn persist_active_scene(path: Option<String>) -> anyhow::Result<()> {
    let state_path = state_file_path()?;
    let parent = state_path
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| state_path.clone());
    fs::create_dir_all(&parent)?;
    let state = StateFile { active_scene: path };
    let payload = serde_json::to_string_pretty(&state)?;
    fs::write(state_path, payload)?;
    Ok(())
}

fn read_state() -> anyhow::Result<StateFile> {
    let state_path = state_file_path()?;
    if !state_path.exists() {
        return Ok(StateFile::default());
    }
    let raw = fs::read_to_string(&state_path)?;
    let parsed: StateFile = serde_json::from_str(&raw)?;
    Ok(parsed)
}

fn state_file_path() -> anyhow::Result<PathBuf> {
    let scenes_dir = scenes_dir()?;
    let base = scenes_dir
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| scenes_dir.clone());
    Ok(base.join("state.json"))
}

fn now_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn now_iso() -> String {
    Utc::now().to_rfc3339()
}

fn default_device_index() -> u32 {
    1
}

fn normalize_devices(
    devs: Vec<LightingDevice>,
    device_types: &[crate::SceneDeviceType],
) -> Vec<LightingDevice> {
    let total = devs.len();
    let type_by_id: HashMap<String, &crate::SceneDeviceType> = device_types
        .iter()
        .filter_map(|entry| {
            let id = entry.id.trim();
            if id.is_empty() {
                None
            } else {
                Some((id.to_string(), entry))
            }
        })
        .collect();
    devs.into_iter()
        .enumerate()
        .map(|(idx, mut d)| {
            d.children = None; // only root holds children
            if d.position.is_none() {
                d.position = Some(idx as u32);
            }
            if d.assigned_channel.is_none() {
                d.assigned_channel = Some(0);
            }
            // ensure x/y exist and are within 0..=100; default to spread across width
            if d.x.is_nan() || d.x.is_infinite() {
                d.x = 50.0;
            }
            if d.y.is_nan() || d.y.is_infinite() {
                d.y = 50.0;
            }
            // If x/y are zero/unset, provide a simple layout based on index
            if (d.x - 0.0).abs() < std::f64::EPSILON && (d.y - 0.0).abs() < std::f64::EPSILON {
                // distribute along the width by position
                let pos = d.position.unwrap_or(idx as u32) as f64;
                // spread percentage across 10-90 range
                let pct = 10.0 + (pos * 80.0 / (total.max(1) as f64));
                d.x = pct.min(90.0).max(10.0);
                d.y = 50.0;
            }
            let mut resolved_type: Option<crate::DeviceType> = None;
            let mut used_type_id = false;
            if let Some(id) = d.device_type_id.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
                if let Some(entry) = type_by_id.get(id) {
                    used_type_id = true;
                    if let Some(dt) = parse_device_type(entry.device.as_str()) {
                        resolved_type = Some(dt);
                    }
                    let mapped: Vec<crate::DeviceChannel> = entry
                        .config
                        .iter()
                        .enumerate()
                        .filter_map(|(idx, ch)| {
                            let trimmed = ch.id.trim();
                            if trimmed.is_empty() {
                                None
                            } else {
                                Some(crate::DeviceChannel {
                                    key: idx as u32,
                                    name: Some(trimmed.to_string()),
                                })
                            }
                        })
                        .collect();
                    d.channels = Some(mapped);
                }
            }
            if resolved_type.is_none() {
                resolved_type = d.device_type.clone();
            }
            if resolved_type.is_none() {
                resolved_type = Some(crate::DeviceType::Custom);
            }
            d.device_type = resolved_type;
            if !used_type_id && d.channels.as_ref().map(|c| c.is_empty()).unwrap_or(true) {
                if let Some(dt) = d.device_type.as_ref() {
                    if let Some(defaults) = device_defs::default_channels_for_type(dt.id()) {
                        d.channels = Some(defaults);
                    }
                }
            }
            d
        })
        .collect()
}

fn parse_device_type(input: &str) -> Option<crate::DeviceType> {
    match input.to_uppercase().as_str() {
        "CUSTOM" => Some(crate::DeviceType::Custom),
        "FOG_MACHINE" => Some(crate::DeviceType::FogMachine),
        "PAR_LED" => Some(crate::DeviceType::ParLed),
        "BEAM_LIGHT" | "BEAM_MOVING_HEAD" | "BEAM" => Some(crate::DeviceType::BeamMovingHead),
        "WASH_MOVING_HEAD" | "WASH" => Some(crate::DeviceType::WashMovingHead),
        "SPOT_MOVING_HEAD" | "SPOT" => Some(crate::DeviceType::SpotMovingHead),
        "STROBE" => Some(crate::DeviceType::Strobe),
        "HAZER" => Some(crate::DeviceType::Hazer),
        "CO2" => Some(crate::DeviceType::Co2),
        "SPARKULAR" => Some(crate::DeviceType::Sparkular),
        "DMX_FAN" => Some(crate::DeviceType::DmxFan),
        "PIXEL_BAR" => Some(crate::DeviceType::PixelBar),
        "MATRIX_PANEL" => Some(crate::DeviceType::MatrixPanel),
        "LASER" => Some(crate::DeviceType::Laser),
        "DMX_NODE" => Some(crate::DeviceType::DmxNode),
        "DIMMER_PACK" => Some(crate::DeviceType::DimmerPack),
        "RELAY" => Some(crate::DeviceType::Relay),
        _ => None,
    }
}
