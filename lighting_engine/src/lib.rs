use napi::bindgen_prelude::*;
use napi_derive::napi;

mod types;
mod device_defs;
mod engine;
mod scenes;

pub use types::*;
pub use device_defs::*;

#[napi]
pub fn init() -> Result<()> {
    engine::init().map_err(to_napi)?;
    Ok(())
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
pub fn add_device_to_scene(path: Option<String>) -> Result<Scene> {
    scenes::add_device_to_scene(path).map_err(to_napi)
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
    channels: Option<Vec<DeviceChannel>>,
) -> Result<Scene> {
    scenes::set_device_meta(path, device_id, name, enabled, device_type, channels).map_err(to_napi)
}

#[napi]
pub fn list_device_types() -> Vec<DeviceTypeInfo> {
    device_defs::device_type_infos()
}

fn to_napi(err: anyhow::Error) -> Error {
    Error::new(Status::GenericFailure, err.to_string())
}
