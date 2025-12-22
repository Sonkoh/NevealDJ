use napi::bindgen_prelude::*;
use napi_derive::napi;
use serde::{Deserialize, Serialize};

mod engine;
mod scenes;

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

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct SceneMeta {
    pub name: String,
    pub file_name: String,
    pub path: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct Scene {
    pub name: String,
    pub created_at: String,
    pub devices: Vec<LightingDevice>,
    pub cues: Vec<SceneCue>,
    pub path: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct SceneCue {
    pub id: String,
    pub name: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct LightingDevice {
    pub id: String,
    pub name: String,
    pub icon: Option<String>,
    pub children: Option<Vec<LightingDevice>>,
    pub enabled: Option<bool>,
    #[serde(rename = "type")]
    pub device_type: Option<DeviceType>,
    pub channels: Option<Vec<DeviceChannel>>,
    pub assigned_channel: Option<u32>,
    pub position: Option<u32>,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct DeviceChannel {
    pub id: String,
    pub key: u32,
    pub value: u32,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(string_enum)]
pub enum DeviceType {
    #[serde(rename = "FOG_MACHINE")]
    FogMachine,
    #[serde(rename = "PAR_LED")]
    ParLed,
    #[serde(rename = "BEAM_LIGHT")]
    Beam,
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
) -> Result<Scene> {
    scenes::set_device_meta(path, device_id, name, enabled).map_err(to_napi)
}

fn to_napi(err: anyhow::Error) -> Error {
    Error::new(Status::GenericFailure, err.to_string())
}
