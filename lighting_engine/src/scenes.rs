use crate::engine;
use crate::{LightingDevice, Scene, SceneCue, SceneMeta};
use crate::device_defs;
use anyhow::Context;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Serialize, Deserialize)]
struct SceneFile {
    name: String,
    #[serde(default = "now_iso", alias = "createdAt")]
    created_at: String,
    #[serde(default = "default_device_index", alias = "nextDeviceIndex")]
    next_device_index: u32,
    #[serde(default, alias = "fixtures")]
    devices: Vec<LightingDevice>,
    #[serde(default)]
    cues: Vec<SceneCue>,
    #[serde(default)]
    trusses: Vec<crate::TrussLayout>,
}

#[derive(Serialize, Deserialize, Default)]
struct StateFile {
    active_scene: Option<String>,
}

pub fn scenes_dir() -> anyhow::Result<PathBuf> {
    engine::scenes_dir()
}

pub fn list_scenes() -> anyhow::Result<Vec<SceneMeta>> {
    let dir = scenes_dir()?;
    let entries = fs::read_dir(&dir)
        .with_context(|| format!("Reading scenes dir {}", dir.display()))?;
    let mut items = Vec::new();
    for entry in entries {
        if let Ok(entry) = entry {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            if path.extension().and_then(|s| s.to_str()) != Some("json") {
                continue;
            }
            let file_name = path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or_default()
                .to_string();
            let name = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("scene")
                .to_string();
            items.push(SceneMeta {
                name,
                file_name,
                path: path.to_string_lossy().to_string(),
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
    let file_name = format!("{}-{}.json", safe_name, timestamp.replace(':', "-"));
    let path = dir.join(&file_name);

    let scene = SceneFile {
        name: name.clone(),
        created_at: timestamp.clone(),
        next_device_index: default_device_index(),
        devices: Vec::new(),
        cues: Vec::new(),
        trusses: Vec::new(),
    };
    let payload = serde_json::to_string_pretty(&scene)?;
    fs::write(&path, payload)?;

    let meta = SceneMeta {
        name,
        file_name,
        path: path.to_string_lossy().to_string(),
    };
    persist_active_scene(Some(meta.path.clone()))?;
    Ok(meta)
}

pub fn read_scene(path: Option<String>) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    let raw = fs::read_to_string(&resolved)
        .with_context(|| format!("Reading scene {}", resolved.display()))?;
    let parsed: SceneFile = serde_json::from_str(&raw)?;
    let created = if parsed.created_at.trim().is_empty() {
        now_iso()
    } else {
        parsed.created_at.clone()
    };
    let devices = normalize_devices(parsed.devices);
    Ok(Scene {
        name: parsed.name,
        created_at: created,
        devices,
        cues: parsed.cues,
        trusses: parsed.trusses,
        path: resolved.to_string_lossy().to_string(),
    })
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
        let resolved = PathBuf::from(path);
        if resolved.exists() {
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
            return Ok(Some(SceneMeta {
                name,
                file_name,
                path: resolved.to_string_lossy().to_string(),
            }));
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
        device_type: Some(crate::DeviceType::Custom),
        x: 50.0,
        y: 50.0,
        channels: Some(Vec::new()),
        assigned_channel: Some(0),
        position: None,
    })
}

pub fn add_device_to_scene(path: Option<String>, device_type: Option<String>) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    let raw = fs::read_to_string(&resolved)
        .with_context(|| format!("Reading scene {}", resolved.display()))?;
    let mut parsed: SceneFile = serde_json::from_str(&raw)?;
    let mut device = create_device_template()?;
    let next_index = parsed.next_device_index;
    device.name = format!("DMX_{}", next_index);
    device.device_type = device_type
        .as_ref()
        .and_then(|s| parse_device_type(s.as_str()))
        .or(Some(crate::DeviceType::Custom));
    if device.channels.as_ref().map(|c| c.is_empty()).unwrap_or(true) {
        if let Some(dt) = device.device_type.as_ref() {
            if let Some(defaults) = device_defs::default_channels_for_type(dt.id()) {
                device.channels = Some(defaults);
            } else {
                device.channels = Some(Vec::new());
            }
        }
    }
    device.position = Some(parsed.devices.len() as u32);
    parsed.devices.push(device);
    parsed.next_device_index = next_index.saturating_add(1);
    let payload = serde_json::to_string_pretty(&parsed)?;
    if let Some(parent) = resolved.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(&resolved, payload)?;
    persist_active_scene(Some(resolved.to_string_lossy().to_string()))?;
    let devices = normalize_devices(parsed.devices);
    let created_at = if parsed.created_at.trim().is_empty() {
        now_iso()
    } else {
        parsed.created_at.clone()
    };
    Ok(Scene {
        name: parsed.name,
        created_at,
        devices,
        cues: parsed.cues,
        trusses: parsed.trusses,
        path: resolved.to_string_lossy().to_string(),
    })
}

pub fn delete_device_from_scene(path: Option<String>, device_id: String) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    let raw = fs::read_to_string(&resolved)
        .with_context(|| format!("Reading scene {}", resolved.display()))?;
    let mut parsed: SceneFile = serde_json::from_str(&raw)?;
    let before = parsed.devices.len();
    parsed.devices.retain(|d| d.id != device_id);
    if parsed.devices.len() == before {
        anyhow::bail!("Device {} not found in scene", device_id);
    }
    let payload = serde_json::to_string_pretty(&parsed)?;
    if let Some(parent) = resolved.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(&resolved, payload)?;
    persist_active_scene(Some(resolved.to_string_lossy().to_string()))?;
    let devices = normalize_devices(parsed.devices);
    let created_at = if parsed.created_at.trim().is_empty() {
        now_iso()
    } else {
        parsed.created_at.clone()
    };
    Ok(Scene {
        name: parsed.name,
        created_at,
        devices,
        cues: parsed.cues,
        trusses: parsed.trusses,
        path: resolved.to_string_lossy().to_string(),
    })
}

pub fn set_device_channel(
    path: Option<String>,
    device_id: String,
    channel: Option<u32>,
) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    let raw = fs::read_to_string(&resolved)
        .with_context(|| format!("Reading scene {}", resolved.display()))?;
    let mut parsed: SceneFile = serde_json::from_str(&raw)?;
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
    let payload = serde_json::to_string_pretty(&parsed)?;
    if let Some(parent) = resolved.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(&resolved, payload)?;
    persist_active_scene(Some(resolved.to_string_lossy().to_string()))?;
    let devices = normalize_devices(parsed.devices);
    let created_at = if parsed.created_at.trim().is_empty() {
        now_iso()
    } else {
        parsed.created_at.clone()
    };
    Ok(Scene {
        name: parsed.name,
        created_at,
        devices,
        cues: parsed.cues,
        trusses: parsed.trusses,
        path: resolved.to_string_lossy().to_string(),
    })
}

pub fn set_device_meta(
    path: Option<String>,
    device_id: String,
    name: Option<String>,
    enabled: Option<bool>,
    device_type: Option<String>,
    channels: Option<Vec<crate::DeviceChannel>>,
    x: Option<f64>,
    y: Option<f64>,
) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    let raw = fs::read_to_string(&resolved)
        .with_context(|| format!("Reading scene {}", resolved.display()))?;
    let mut parsed: SceneFile = serde_json::from_str(&raw)?;
    let mut found = false;
    for dev in parsed.devices.iter_mut() {
        if dev.id == device_id {
            if let Some(n) = name.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
                dev.name = n.to_string();
            }
            if let Some(flag) = enabled {
                dev.enabled = Some(flag);
            }
            if let Some(dt) = device_type
                .as_ref()
                .and_then(|s| parse_device_type(s.as_str()))
            {
                let current_type = dev.device_type.clone();
                let changed_type = current_type.as_ref().map(|x| x.id()) != Some(dt.id());
                dev.device_type = Some(dt.clone());
                if changed_type {
                    if let Some(defaults) = device_defs::default_channels_for_type(dt.id()) {
                        dev.channels = Some(defaults);
                    } else {
                        dev.channels = Some(Vec::new());
                    }
                } else if dev.channels.as_ref().map(|c| c.is_empty()).unwrap_or(true) && channels.is_none() {
                    if let Some(defaults) = device_defs::default_channels_for_type(dt.id()) {
                        dev.channels = Some(defaults);
                    }
                }
            }
            if let Some(ch) = channels.as_ref() {
                dev.channels = Some(ch.clone());
            }
            if let Some(nx) = x {
                dev.x = nx;
            }
            if let Some(ny) = y {
                dev.y = ny;
            }
            found = true;
            break;
        }
    }
    if !found {
        anyhow::bail!("Device {} not found in scene", device_id);
    }
    let payload = serde_json::to_string_pretty(&parsed)?;
    if let Some(parent) = resolved.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(&resolved, payload)?;
    persist_active_scene(Some(resolved.to_string_lossy().to_string()))?;
    let devices = normalize_devices(parsed.devices);
    let created_at = if parsed.created_at.trim().is_empty() {
        now_iso()
    } else {
        parsed.created_at.clone()
    };
    Ok(Scene {
        name: parsed.name,
        created_at,
        devices,
        cues: parsed.cues,
        trusses: parsed.trusses,
        path: resolved.to_string_lossy().to_string(),
    })
}

pub fn set_trusses(
    path: Option<String>,
    trusses: Vec<crate::TrussLayout>,
) -> anyhow::Result<Scene> {
    let resolved = resolve_scene_path(path)?;
    let raw = fs::read_to_string(&resolved)
        .with_context(|| format!("Reading scene {}", resolved.display()))?;
    let mut parsed: SceneFile = serde_json::from_str(&raw)?;
    parsed.trusses = trusses;
    let payload = serde_json::to_string_pretty(&parsed)?;
    if let Some(parent) = resolved.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(&resolved, payload)?;
    persist_active_scene(Some(resolved.to_string_lossy().to_string()))?;
    let devices = normalize_devices(parsed.devices);
    let created_at = if parsed.created_at.trim().is_empty() {
        now_iso()
    } else {
        parsed.created_at.clone()
    };
    Ok(Scene {
        name: parsed.name,
        created_at,
        devices,
        cues: parsed.cues,
        trusses: parsed.trusses,
        path: resolved.to_string_lossy().to_string(),
    })
}

fn resolve_scene_path(path: Option<String>) -> anyhow::Result<PathBuf> {
    if let Some(p) = path {
        let candidate = PathBuf::from(p.clone());
        if candidate.is_absolute() {
            return Ok(candidate);
        }
        return Ok(scenes_dir()?.join(candidate));
    }
    let state = read_state()?;
    if let Some(active) = state.active_scene {
        return Ok(PathBuf::from(active));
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

fn normalize_devices(devs: Vec<LightingDevice>) -> Vec<LightingDevice> {
    let total = devs.len();
    devs.into_iter()
        .enumerate()
        .map(|(idx, mut d)| {
            d.children = None; // only root holds children
            if d.position.is_none() {
                d.position = Some(idx as u32);
            }
            if d.device_type.is_none() {
                d.device_type = Some(crate::DeviceType::Custom);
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
            if d.channels.as_ref().map(|c| c.is_empty()).unwrap_or(true) {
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
