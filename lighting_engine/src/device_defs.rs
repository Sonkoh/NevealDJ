use serde::{Deserialize, Serialize};
use napi_derive::napi;

#[derive(Clone, Copy)]
pub struct DeviceChannelDef {
    pub id: &'static str,
    pub name: &'static str,
    pub description: &'static str,
}

#[derive(Clone, Copy)]
pub struct DeviceTypeDef {
    pub id: &'static str,
    pub description: &'static str,
    pub translation_key: &'static str,
    pub channels: &'static [DeviceChannelDef],
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct DeviceChannelInfo {
    pub id: String,
    pub name: String,
    pub description: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[napi(object)]
pub struct DeviceTypeInfo {
    pub id: String,
    pub description: String,
    pub translation_key: String,
    pub channels: Vec<DeviceChannelInfo>,
}

pub const DEVICE_TYPES: &[DeviceTypeDef] = &[
    DeviceTypeDef {
        id: "CUSTOM",
        description: "Custom fixture definition",
        translation_key: "lighting.deviceType.custom",
        channels: &[],
    },
    DeviceTypeDef {
        id: "PAR_LED",
        description: "Par LED RGB/RGBW/RGBWAUV with color control and macros",
        translation_key: "lighting.deviceType.parLed",
        channels: &[
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "Overall intensity" },
            DeviceChannelDef { id: "CH_RED", name: "Red", description: "Red amount" },
            DeviceChannelDef { id: "CH_GREEN", name: "Green", description: "Green amount" },
            DeviceChannelDef { id: "CH_BLUE", name: "Blue", description: "Blue amount" },
            DeviceChannelDef { id: "CH_WHITE", name: "White/Amber", description: "Warm/cool tint" },
            DeviceChannelDef { id: "CH_UV", name: "UV", description: "Ultraviolet for fluorescence" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "Strobe speed" },
            DeviceChannelDef { id: "CH_PROGRAM", name: "Programs", description: "Built-in auto macros" },
        ],
    },
    DeviceTypeDef {
        id: "WASH_MOVING_HEAD",
        description: "Wash moving head with color and zoom",
        translation_key: "lighting.deviceType.washMovingHead",
        channels: &[
            DeviceChannelDef { id: "CH_PAN", name: "Pan", description: "Horizontal movement" },
            DeviceChannelDef { id: "CH_PAN_FINE", name: "Pan fine", description: "Fine pan adjustment" },
            DeviceChannelDef { id: "CH_TILT", name: "Tilt", description: "Vertical movement" },
            DeviceChannelDef { id: "CH_TILT_FINE", name: "Tilt fine", description: "Fine tilt adjustment" },
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "Overall intensity" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "Strobe" },
            DeviceChannelDef { id: "CH_RED", name: "Red", description: "Red level" },
            DeviceChannelDef { id: "CH_GREEN", name: "Green", description: "Green level" },
            DeviceChannelDef { id: "CH_BLUE", name: "Blue", description: "Blue level" },
            DeviceChannelDef { id: "CH_WHITE", name: "White", description: "Brightness boost" },
            DeviceChannelDef { id: "CH_ZOOM", name: "Zoom", description: "Beam spread" },
            DeviceChannelDef { id: "CH_PROGRAM", name: "Programs", description: "Auto shows" },
        ],
    },
    DeviceTypeDef {
        id: "BEAM_MOVING_HEAD",
        description: "Beam moving head with color, gobos, and prism",
        translation_key: "lighting.deviceType.beamMovingHead",
        channels: &[
            DeviceChannelDef { id: "CH_PAN", name: "Pan", description: "Horizontal movement" },
            DeviceChannelDef { id: "CH_PAN_FINE", name: "Pan fine", description: "Fine horizontal control" },
            DeviceChannelDef { id: "CH_TILT", name: "Tilt", description: "Vertical movement" },
            DeviceChannelDef { id: "CH_TILT_FINE", name: "Tilt fine", description: "Fine vertical control" },
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "Intensity" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "Fast flash" },
            DeviceChannelDef { id: "CH_COLOR", name: "Color", description: "Preset color wheel" },
            DeviceChannelDef { id: "CH_GOBO", name: "Gobo", description: "Projected pattern" },
            DeviceChannelDef { id: "CH_GOBO_ROT", name: "Gobo rotation", description: "Pattern rotation" },
            DeviceChannelDef { id: "CH_PRISM", name: "Prism", description: "Beam multiplication" },
            DeviceChannelDef { id: "CH_PRISM_ROT", name: "Prism rotation", description: "Prism spin" },
            DeviceChannelDef { id: "CH_FOCUS", name: "Focus", description: "Beam sharpness" },
        ],
    },
    DeviceTypeDef {
        id: "SPOT_MOVING_HEAD",
        description: "Spot moving head with color, gobos, focus, and zoom",
        translation_key: "lighting.deviceType.spotMovingHead",
        channels: &[
            DeviceChannelDef { id: "CH_PAN", name: "Pan", description: "Horizontal movement" },
            DeviceChannelDef { id: "CH_PAN_FINE", name: "Pan fine", description: "Fine adjustment" },
            DeviceChannelDef { id: "CH_TILT", name: "Tilt", description: "Vertical movement" },
            DeviceChannelDef { id: "CH_TILT_FINE", name: "Tilt fine", description: "Fine adjustment" },
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "Intensity" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "Strobe" },
            DeviceChannelDef { id: "CH_COLOR", name: "Color", description: "Color wheel" },
            DeviceChannelDef { id: "CH_GOBO", name: "Gobo", description: "Projected figure" },
            DeviceChannelDef { id: "CH_GOBO_ROT", name: "Gobo rotation", description: "Gobo spin" },
            DeviceChannelDef { id: "CH_FOCUS", name: "Focus", description: "Gobo focus" },
            DeviceChannelDef { id: "CH_ZOOM", name: "Zoom", description: "Spot size" },
            DeviceChannelDef { id: "CH_PROGRAM", name: "Programs", description: "Auto macros" },
        ],
    },
    DeviceTypeDef {
        id: "STROBE",
        description: "DMX strobe",
        translation_key: "lighting.deviceType.strobe",
        channels: &[
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "Flash intensity" },
            DeviceChannelDef { id: "CH_SPEED", name: "Speed", description: "Strobe frequency" },
            DeviceChannelDef { id: "CH_DURATION", name: "Duration", description: "Flash length" },
            DeviceChannelDef { id: "CH_PROGRAM", name: "Programs", description: "Auto patterns" },
        ],
    },
    DeviceTypeDef {
        id: "FOG_MACHINE",
        description: "Fog machine",
        translation_key: "lighting.deviceType.fogMachine",
        channels: &[
            DeviceChannelDef { id: "CH_FOG", name: "Fog", description: "Fog output" },
            DeviceChannelDef { id: "CH_FAN", name: "Fan", description: "Fog dispersion" },
            DeviceChannelDef { id: "CH_TIMER", name: "Timer", description: "Auto/timer mode" },
        ],
    },
    DeviceTypeDef {
        id: "HAZER",
        description: "DMX hazer",
        translation_key: "lighting.deviceType.hazer",
        channels: &[
            DeviceChannelDef { id: "CH_OUTPUT", name: "Haze output", description: "Amount of haze" },
            DeviceChannelDef { id: "CH_FAN", name: "Fan", description: "Haze distribution" },
            DeviceChannelDef { id: "CH_DENSITY", name: "Density", description: "Haze thickness" },
        ],
    },
    DeviceTypeDef {
        id: "CO2",
        description: "CO₂ machine",
        translation_key: "lighting.deviceType.co2",
        channels: &[
            DeviceChannelDef { id: "CH_FIRE", name: "Fire", description: "Trigger CO₂ jet" },
            DeviceChannelDef { id: "CH_DURATION", name: "Duration", description: "Shot duration" },
            DeviceChannelDef { id: "CH_LOCK", name: "Safety", description: "Safety lock" },
        ],
    },
    DeviceTypeDef {
        id: "SPARKULAR",
        description: "Sparkular (cold spark)",
        translation_key: "lighting.deviceType.sparkular",
        channels: &[
            DeviceChannelDef { id: "CH_HEIGHT", name: "Height", description: "Spark height" },
            DeviceChannelDef { id: "CH_DENSITY", name: "Density", description: "Spark amount" },
            DeviceChannelDef { id: "CH_ENABLE", name: "Enable", description: "Toggle output" },
            DeviceChannelDef { id: "CH_MODE", name: "Mode", description: "Continuous/pulse/auto" },
            DeviceChannelDef { id: "CH_LOCK", name: "Safety", description: "Emergency lock" },
        ],
    },
    DeviceTypeDef {
        id: "DMX_FAN",
        description: "DMX fan",
        translation_key: "lighting.deviceType.dmxFan",
        channels: &[
            DeviceChannelDef { id: "CH_SPEED", name: "Speed", description: "Air speed" },
            DeviceChannelDef { id: "CH_DIRECTION", name: "Direction", description: "Airflow direction" },
            DeviceChannelDef { id: "CH_PROGRAM", name: "Programs", description: "Auto modes" },
        ],
    },
    DeviceTypeDef {
        id: "PIXEL_BAR",
        description: "Pixel/LED bar",
        translation_key: "lighting.deviceType.pixelBar",
        channels: &[
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "Overall brightness" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "Flash" },
            DeviceChannelDef { id: "CH_MACRO", name: "Color macro", description: "Preset colors" },
            DeviceChannelDef { id: "CH_PIXELS", name: "Pixels RGB", description: "RGB per pixel (segments)" },
        ],
    },
    DeviceTypeDef {
        id: "MATRIX_PANEL",
        description: "LED matrix / pixel panel",
        translation_key: "lighting.deviceType.matrixPanel",
        channels: &[
            DeviceChannelDef { id: "CH_DIMMER", name: "Master dimmer", description: "Overall brightness" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "Strobe" },
            DeviceChannelDef { id: "CH_PIXELS", name: "RGB per cell", description: "Per-pixel color" },
        ],
    },
    DeviceTypeDef {
        id: "LASER",
        description: "DMX laser",
        translation_key: "lighting.deviceType.laser",
        channels: &[
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "Laser power" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "Strobe" },
            DeviceChannelDef { id: "CH_COLOR", name: "Color", description: "Laser color" },
            DeviceChannelDef { id: "CH_FIGURE", name: "Figure", description: "Graphic pattern" },
            DeviceChannelDef { id: "CH_SIZE", name: "Size", description: "Pattern scale" },
            DeviceChannelDef { id: "CH_ROTATION", name: "Rotation", description: "Pattern rotation" },
            DeviceChannelDef { id: "CH_MOVE_X", name: "Move X", description: "Horizontal position" },
            DeviceChannelDef { id: "CH_MOVE_Y", name: "Move Y", description: "Vertical position" },
            DeviceChannelDef { id: "CH_PROGRAM", name: "Programs", description: "Auto shows" },
        ],
    },
    DeviceTypeDef {
        id: "DMX_NODE",
        description: "DMX/Art-Net/sACN node",
        translation_key: "lighting.deviceType.dmxNode",
        channels: &[
            DeviceChannelDef { id: "CH_MODE", name: "Mode", description: "DMX / Art-Net / sACN" },
            DeviceChannelDef { id: "CH_ADDRESS", name: "Address", description: "Universe or base channel" },
            DeviceChannelDef { id: "CH_TEST", name: "Test", description: "Test signal" },
            DeviceChannelDef { id: "CH_STATUS", name: "Status", description: "Diagnostics" },
        ],
    },
    DeviceTypeDef {
        id: "DIMMER_PACK",
        description: "4-channel dimmer pack",
        translation_key: "lighting.deviceType.dimmerPack",
        channels: &[
            DeviceChannelDef { id: "CH_DIMMER_1", name: "Dimmer 1", description: "Output 1 intensity" },
            DeviceChannelDef { id: "CH_DIMMER_2", name: "Dimmer 2", description: "Output 2 intensity" },
            DeviceChannelDef { id: "CH_DIMMER_3", name: "Dimmer 3", description: "Output 3 intensity" },
            DeviceChannelDef { id: "CH_DIMMER_4", name: "Dimmer 4", description: "Output 4 intensity" },
        ],
    },
    DeviceTypeDef {
        id: "RELAY",
        description: "4-channel DMX relay",
        translation_key: "lighting.deviceType.relay",
        channels: &[
            DeviceChannelDef { id: "CH_RELAY_1", name: "Relay 1", description: "On/Off output 1" },
            DeviceChannelDef { id: "CH_RELAY_2", name: "Relay 2", description: "On/Off output 2" },
            DeviceChannelDef { id: "CH_RELAY_3", name: "Relay 3", description: "On/Off output 3" },
            DeviceChannelDef { id: "CH_RELAY_4", name: "Relay 4", description: "On/Off output 4" },
        ],
    },
];

pub fn device_type_def(kind: &str) -> Option<&'static DeviceTypeDef> {
    DEVICE_TYPES.iter().find(|d| d.id.eq_ignore_ascii_case(kind))
}

pub fn device_type_infos() -> Vec<DeviceTypeInfo> {
    DEVICE_TYPES
        .iter()
        .map(|t| DeviceTypeInfo {
            id: t.id.to_string(),
            description: t.description.to_string(),
            translation_key: t.translation_key.to_string(),
            channels: t
                .channels
                .iter()
                .map(|c| DeviceChannelInfo {
                    id: c.id.to_string(),
                    name: c.name.to_string(),
                    description: c.description.to_string(),
                })
                .collect(),
        })
        .collect()
}
