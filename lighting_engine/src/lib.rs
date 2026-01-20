use napi::bindgen_prelude::*;
use napi_derive::napi;

mod types;
mod device_defs;
mod engine;
mod scenes;
mod dmx;

pub use types::*;
pub use device_defs::*;
pub use dmx::*;

#[napi]
pub fn init() -> Result<()> {
    dmx::init_bus();
    engine::init().map_err(to_napi)?;
    Ok(())
}

#[napi]
pub fn set_dmx_value(channel: u32, value: u32) -> Result<()> {
    let clamped = value.min(255) as u8;
    dmx::set_channel_value(channel, clamped).map_err(to_napi)?;
    Ok(())
}

#[napi]
pub fn get_dmx_value(channel: u32) -> Result<u32> {
    let value = dmx::get_channel_value(channel).map_err(to_napi)?;
    Ok(value as u32)
}

#[napi]
pub fn get_dmx_universe() -> Result<Vec<u32>> {
    let snapshot = dmx::snapshot().map_err(to_napi)?;
    Ok(snapshot.iter().map(|v| *v as u32).collect())
}

#[napi]
pub struct LightingEngine;

#[napi]
impl LightingEngine {
    #[napi(constructor)]
    pub fn new() -> Self {
        LightingEngine
    }

    #[napi]
    pub fn ping(&self) -> String {
        "lighting_engine base ready".to_string()
    }
}

#[napi]
pub fn lighting_scenes_dir() -> Result<String> {
    scenes::scenes_dir()
        .map(|p| p.to_string_lossy().to_string())
        .map_err(to_napi)
}

#[napi]
pub fn lighting_default_scenes_dir() -> Result<String> {
    engine::default_scenes_dir()
        .map(|p| p.to_string_lossy().to_string())
        .map_err(to_napi)
}

#[napi]
pub fn set_scenes_dir(path: Option<String>) -> Result<()> {
    engine::set_scenes_dir(path).map_err(to_napi)
}

#[napi]
pub fn list_scenes() -> Result<Vec<SceneMeta>> {
    scenes::list_scenes().map_err(to_napi)
}

#[napi]
pub fn create_scene(name: String) -> Result<SceneMeta> {
    scenes::create_scene(name).map_err(to_napi)
}

#[napi]
pub fn read_scene(path: Option<String>) -> Result<Scene> {
    scenes::read_scene(path).map_err(to_napi)
}

#[napi]
pub fn set_active_scene(path: String) -> Result<SceneMeta> {
    scenes::set_active_scene(path).map_err(to_napi)
}

#[napi]
pub fn get_active_scene() -> Result<Option<SceneMeta>> {
    scenes::get_active_scene().map_err(to_napi)
}

#[napi]
pub fn create_device_template() -> Result<LightingDevice> {
    scenes::create_device_template().map_err(to_napi)
}

#[napi]
pub fn add_device_to_scene(
    path: Option<String>,
    device_type: Option<String>,
    device_type_id: Option<String>,
) -> Result<Scene> {
    scenes::add_device_to_scene(path, device_type, device_type_id).map_err(to_napi)
}

#[napi]
pub fn delete_device_from_scene(path: Option<String>, device_id: String) -> Result<Scene> {
    scenes::delete_device_from_scene(path, device_id).map_err(to_napi)
}

#[napi]
pub fn set_device_channel(
    path: Option<String>,
    device_id: String,
    channel: Option<u32>,
) -> Result<Scene> {
    scenes::set_device_channel(path, device_id, channel).map_err(to_napi)
}

#[napi]
pub fn set_device_meta(
    path: Option<String>,
    device_id: String,
    name: Option<String>,
    enabled: Option<bool>,
    device_type: Option<String>,
    device_type_id: Option<String>,
    channels: Option<Vec<DeviceChannel>>,
    x: Option<f64>,
    y: Option<f64>,
    rotation: Option<f64>,
    beam_height: Option<f64>,
    folder_id: Option<String>,
) -> Result<Scene> {
    scenes::set_device_meta(
        path,
        device_id,
        name,
        enabled,
        device_type,
        device_type_id,
        channels,
        x,
        y,
        rotation,
        beam_height,
        folder_id,
    )
        .map_err(to_napi)
}

#[napi]
pub fn set_scene_trusses(
    path: Option<String>,
    trusses: Vec<TrussLayout>,
) -> Result<Scene> {
    scenes::set_trusses(path, trusses).map_err(to_napi)
}

#[napi]
pub fn set_scene_device_folders(
    path: Option<String>,
    folders: Vec<SceneDeviceFolder>,
) -> Result<Scene> {
    scenes::set_device_folders(path, folders).map_err(to_napi)
}

#[napi]
pub fn set_scene_device_types(
    path: Option<String>,
    device_types: Vec<SceneDeviceType>,
) -> Result<Scene> {
    scenes::set_device_types(path, device_types).map_err(to_napi)
}

#[napi]
pub fn set_scene_layout_unit(path: Option<String>, unit: String) -> Result<Scene> {
    scenes::set_scene_layout_unit(path, unit).map_err(to_napi)
}

#[napi]
pub fn set_scene_cues(
    path: Option<String>,
    cues: Vec<SceneCue>,
    cue_smooth_ms: Option<u32>,
) -> Result<Scene> {
    scenes::set_scene_cues(path, cues, cue_smooth_ms).map_err(to_napi)
}

#[napi]
pub fn undo_scene(path: Option<String>) -> Result<Scene> {
    scenes::undo_scene(path).map_err(to_napi)
}

#[napi]
pub fn flush_scene_writes() -> Result<()> {
    scenes::flush_scene_writes().map_err(to_napi)?;
    Ok(())
}

#[napi]
pub fn list_device_types() -> Vec<DeviceTypeInfo> {
    device_defs::device_type_infos()
}

fn to_napi(err: anyhow::Error) -> Error {
    Error::new(Status::GenericFailure, err.to_string())
}
