use napi_derive::napi;
use serde::{Deserialize, Serialize};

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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layout_unit: Option<String>,
    pub devices: Vec<LightingDevice>,
    pub cues: Vec<SceneCue>,
    #[serde(default)]
    pub trusses: Vec<TrussLayout>,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<LightingDevice>>,
    pub enabled: Option<bool>,
    #[serde(rename = "type")]
    pub device_type: Option<DeviceType>,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[napi(js_name = "beam_height")]
    pub beam_height: Option<f64>,
    pub channels: Option<Vec<DeviceChannel>>,
    #[napi(js_name = "assigned_channel")]
    pub assigned_channel: Option<u32>,
    pub position: Option<u32>,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct TrussLayout {
    pub id: String,
    pub label: Option<String>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    #[serde(default)]
    pub rotation: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct DeviceChannel {
    pub key: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[napi(string_enum)]
pub enum DeviceType {
    #[serde(rename = "CUSTOM")]
    Custom,
    #[serde(rename = "FOG_MACHINE")]
    FogMachine,
    #[serde(rename = "PAR_LED")]
    ParLed,
    #[serde(rename = "WASH_MOVING_HEAD")]
    WashMovingHead,
    #[serde(rename = "BEAM_MOVING_HEAD")]
    BeamMovingHead,
    #[serde(rename = "SPOT_MOVING_HEAD")]
    SpotMovingHead,
    #[serde(rename = "STROBE")]
    Strobe,
    #[serde(rename = "HAZER")]
    Hazer,
    #[serde(rename = "CO2")]
    Co2,
    #[serde(rename = "SPARKULAR")]
    Sparkular,
    #[serde(rename = "DMX_FAN")]
    DmxFan,
    #[serde(rename = "PIXEL_BAR")]
    PixelBar,
    #[serde(rename = "MATRIX_PANEL")]
    MatrixPanel,
    #[serde(rename = "LASER")]
    Laser,
    #[serde(rename = "DMX_NODE")]
    DmxNode,
    #[serde(rename = "DIMMER_PACK")]
    DimmerPack,
    #[serde(rename = "RELAY")]
    Relay,
}

impl DeviceType {
    pub fn id(&self) -> &'static str {
        match self {
            DeviceType::Custom => "CUSTOM",
            DeviceType::FogMachine => "FOG_MACHINE",
            DeviceType::ParLed => "PAR_LED",
            DeviceType::WashMovingHead => "WASH_MOVING_HEAD",
            DeviceType::BeamMovingHead => "BEAM_MOVING_HEAD",
            DeviceType::SpotMovingHead => "SPOT_MOVING_HEAD",
            DeviceType::Strobe => "STROBE",
            DeviceType::Hazer => "HAZER",
            DeviceType::Co2 => "CO2",
            DeviceType::Sparkular => "SPARKULAR",
            DeviceType::DmxFan => "DMX_FAN",
            DeviceType::PixelBar => "PIXEL_BAR",
            DeviceType::MatrixPanel => "MATRIX_PANEL",
            DeviceType::Laser => "LASER",
            DeviceType::DmxNode => "DMX_NODE",
            DeviceType::DimmerPack => "DIMMER_PACK",
            DeviceType::Relay => "RELAY",
        }
    }
}
