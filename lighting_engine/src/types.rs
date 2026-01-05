use napi_derive::napi;
use serde::{Deserialize, Serialize};
use serde::de::Deserializer;
use serde::ser::Serializer;
use serde_json::Value;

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
    #[serde(skip_serializing_if = "Option::is_none", alias = "cueSmoothMs", alias = "cue_smooth_ms")]
    pub cue_smooth_ms: Option<u32>,
    #[serde(default)]
    pub device_types: Vec<SceneDeviceType>,
    pub devices: Vec<LightingDevice>,
    pub cues: Vec<SceneCue>,
    #[serde(default)]
    pub trusses: Vec<TrussLayout>,
    #[serde(default, rename = "device_folders", alias = "deviceFolders")]
    pub device_folders: Vec<SceneDeviceFolder>,
    pub path: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct SceneDeviceFolder {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "parent_id", alias = "parentId")]
    pub parent_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<u32>,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct SceneDeviceType {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default, alias = "device_id", alias = "deviceId")]
    pub device: String,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        rename = "channel_count",
        alias = "channelCount"
    )]
    pub channel_count: Option<u32>,
    #[serde(
        default,
        deserialize_with = "deserialize_scene_device_type_channels",
        serialize_with = "serialize_scene_device_type_channels"
    )]
    pub config: Vec<SceneDeviceTypeChannel>,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct SceneDeviceTypeChannel {
    #[serde(default)]
    pub id: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
}

fn deserialize_scene_device_type_channels<'de, D>(
    deserializer: D,
) -> Result<Vec<SceneDeviceTypeChannel>, D::Error>
where
    D: Deserializer<'de>,
{
    let raw = Vec::<Value>::deserialize(deserializer)?;
    let mut next = Vec::with_capacity(raw.len());
    for entry in raw {
        match entry {
            Value::String(id) => next.push(SceneDeviceTypeChannel {
                id,
                name: String::new(),
                description: String::new(),
            }),
            Value::Object(_) => {
                let channel =
                    serde_json::from_value::<SceneDeviceTypeChannel>(entry).map_err(serde::de::Error::custom)?;
                next.push(channel);
            }
            _ => {
                // ignore invalid entries
            }
        }
    }
    Ok(next)
}

fn serialize_scene_device_type_channels<S>(
    channels: &Vec<SceneDeviceTypeChannel>,
    serializer: S,
) -> Result<S::Ok, S::Error>
where
    S: Serializer,
{
    let ids: Vec<String> = channels
        .iter()
        .map(|channel| channel.id.trim())
        .filter(|id| !id.is_empty())
        .map(|id| id.to_string())
        .collect();
    ids.serialize(serializer)
}
#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct SceneCueChannel {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub value: u32,
    #[serde(default, skip_serializing_if = "Vec::is_empty", alias = "deviceIds", alias = "device_ids")]
    pub device_ids: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct SceneCueDmx {
    #[serde(default)]
    pub channel: u32,
    #[serde(default)]
    pub value: u32,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct SceneCueTimelinePoint {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct SceneCueTimelineAction {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub start: f64,
    #[serde(default)]
    pub end: f64,
    #[serde(default, alias = "effectId", alias = "effect_id")]
    pub effect_id: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct SceneCueTimelineRecord {
    #[serde(default)]
    pub time: f64,
    #[serde(default, alias = "deviceId", alias = "device_id")]
    pub device_id: String,
    #[serde(default, alias = "channelId", alias = "channel_id")]
    pub channel_id: String,
    #[serde(default)]
    pub value: u32,
    #[serde(default, alias = "actionId", alias = "action_id")]
    pub action_id: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct SceneCueTimeline {
    #[serde(default)]
    pub actions: Vec<SceneCueTimelineAction>,
    #[serde(default)]
    pub records: Vec<SceneCueTimelineRecord>,
    #[serde(default)]
    pub automation: std::collections::HashMap<String, Vec<SceneCueTimelinePoint>>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "endTime", alias = "end_time")]
    pub end_time: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "loop")]
    pub looped: Option<bool>,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct SceneCue {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub channels: Vec<SceneCueChannel>,
    #[serde(default, skip_serializing_if = "Vec::is_empty", alias = "dmxChannels", alias = "dmx_channels")]
    pub dmx: Vec<SceneCueDmx>,
    #[serde(default, skip_serializing_if = "Option::is_none", alias = "timelineCue", alias = "timeline_cue")]
    pub timeline: Option<SceneCueTimeline>,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct LightingDevice {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<LightingDevice>>,
    pub enabled: Option<bool>,
    #[serde(rename = "type", skip_serializing)]
    pub device_type: Option<DeviceType>,
    #[serde(skip_serializing_if = "Option::is_none", alias = "deviceTypeId")]
    pub device_type_id: Option<String>,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[napi(js_name = "beam_height")]
    pub beam_height: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "folder_id", alias = "folderId")]
    #[napi(js_name = "folder_id")]
    pub folder_id: Option<String>,
    #[serde(skip_serializing)]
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
    #[serde(skip_serializing_if = "Option::is_none", rename = "type", alias = "device_type", alias = "deviceType", alias = "kind")]
    #[napi(js_name = "type")]
    pub kind: Option<String>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<f64>,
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
