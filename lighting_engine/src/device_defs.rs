use serde::{Deserialize, Serialize};
use napi_derive::napi;
use crate::DeviceChannel;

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
        description: "lighting.deviceType.custom",
        translation_key: "lighting.deviceType.custom",
        channels: &[],
    },
    DeviceTypeDef {
        id: "PAR_LED",
        description: "lighting.deviceType.parLed",
        translation_key: "lighting.deviceType.parLed",
        channels: &[
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "lighting.channel.ch_dimmer" },
            DeviceChannelDef { id: "CH_RED", name: "Red", description: "lighting.channel.ch_red" },
            DeviceChannelDef { id: "CH_GREEN", name: "Green", description: "lighting.channel.ch_green" },
            DeviceChannelDef { id: "CH_BLUE", name: "Blue", description: "lighting.channel.ch_blue" },
            DeviceChannelDef { id: "CH_WHITE", name: "White/Amber", description: "lighting.channel.ch_white" },
            DeviceChannelDef { id: "CH_UV", name: "UV", description: "lighting.channel.ch_uv" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "lighting.channel.ch_strobe" },
            DeviceChannelDef { id: "CH_PROGRAM", name: "Programs", description: "lighting.channel.ch_program" },
        ],
    },
    DeviceTypeDef {
        id: "WASH_MOVING_HEAD",
        description: "lighting.deviceType.washMovingHead",
        translation_key: "lighting.deviceType.washMovingHead",
        channels: &[
            DeviceChannelDef { id: "CH_PAN", name: "Pan", description: "lighting.channel.ch_pan" },
            DeviceChannelDef { id: "CH_PAN_FINE", name: "Pan fine", description: "lighting.channel.ch_pan_fine" },
            DeviceChannelDef { id: "CH_TILT", name: "Tilt", description: "lighting.channel.ch_tilt" },
            DeviceChannelDef { id: "CH_TILT_FINE", name: "Tilt fine", description: "lighting.channel.ch_tilt_fine" },
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "lighting.channel.ch_dimmer" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "lighting.channel.ch_strobe" },
            DeviceChannelDef { id: "CH_RED", name: "Red", description: "lighting.channel.ch_red" },
            DeviceChannelDef { id: "CH_GREEN", name: "Green", description: "lighting.channel.ch_green" },
            DeviceChannelDef { id: "CH_BLUE", name: "Blue", description: "lighting.channel.ch_blue" },
            DeviceChannelDef { id: "CH_WHITE", name: "White", description: "lighting.channel.ch_white" },
            DeviceChannelDef { id: "CH_ZOOM", name: "Zoom", description: "lighting.channel.ch_zoom" },
            DeviceChannelDef { id: "CH_PROGRAM", name: "Programs", description: "lighting.channel.ch_program" },
        ],
    },
    DeviceTypeDef {
        id: "BEAM_MOVING_HEAD",
        description: "lighting.deviceType.beamMovingHead",
        translation_key: "lighting.deviceType.beamMovingHead",
        channels: &[
            DeviceChannelDef { id: "CH_PAN", name: "Pan", description: "lighting.channel.ch_pan" },
            DeviceChannelDef { id: "CH_PAN_FINE", name: "Pan fine", description: "lighting.channel.ch_pan_fine" },
            DeviceChannelDef { id: "CH_TILT", name: "Tilt", description: "lighting.channel.ch_tilt" },
            DeviceChannelDef { id: "CH_TILT_FINE", name: "Tilt fine", description: "lighting.channel.ch_tilt_fine" },
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "lighting.channel.ch_dimmer" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "lighting.channel.ch_strobe" },
            DeviceChannelDef { id: "CH_COLOR", name: "Color", description: "lighting.channel.ch_color" },
            DeviceChannelDef { id: "CH_GOBO", name: "Gobo", description: "lighting.channel.ch_gobo" },
            DeviceChannelDef { id: "CH_GOBO_ROT", name: "Gobo rotation", description: "lighting.channel.ch_gobo_rot" },
            DeviceChannelDef { id: "CH_PRISM", name: "Prism", description: "lighting.channel.ch_prism" },
            DeviceChannelDef { id: "CH_PRISM_ROT", name: "Prism rotation", description: "lighting.channel.ch_prism_rot" },
            DeviceChannelDef { id: "CH_FOCUS", name: "Focus", description: "lighting.channel.ch_focus" },
        ],
    },
    DeviceTypeDef {
        id: "SPOT_MOVING_HEAD",
        description: "lighting.deviceType.spotMovingHead",
        translation_key: "lighting.deviceType.spotMovingHead",
        channels: &[
            DeviceChannelDef { id: "CH_PAN", name: "Pan", description: "lighting.channel.ch_pan" },
            DeviceChannelDef { id: "CH_PAN_FINE", name: "Pan fine", description: "lighting.channel.ch_pan_fine" },
            DeviceChannelDef { id: "CH_TILT", name: "Tilt", description: "lighting.channel.ch_tilt" },
            DeviceChannelDef { id: "CH_TILT_FINE", name: "Tilt fine", description: "lighting.channel.ch_tilt_fine" },
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "lighting.channel.ch_dimmer" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "lighting.channel.ch_strobe" },
            DeviceChannelDef { id: "CH_COLOR", name: "Color", description: "lighting.channel.ch_color" },
            DeviceChannelDef { id: "CH_GOBO", name: "Gobo", description: "lighting.channel.ch_gobo" },
            DeviceChannelDef { id: "CH_GOBO_ROT", name: "Gobo rotation", description: "lighting.channel.ch_gobo_rot" },
            DeviceChannelDef { id: "CH_FOCUS", name: "Focus", description: "lighting.channel.ch_focus" },
            DeviceChannelDef { id: "CH_ZOOM", name: "Zoom", description: "lighting.channel.ch_zoom" },
            DeviceChannelDef { id: "CH_PROGRAM", name: "Programs", description: "lighting.channel.ch_program" },
        ],
    },
    DeviceTypeDef {
        id: "STROBE",
        description: "lighting.deviceType.strobe",
        translation_key: "lighting.deviceType.strobe",
        channels: &[
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "lighting.channel.ch_dimmer" },
            DeviceChannelDef { id: "CH_SPEED", name: "Speed", description: "lighting.channel.ch_speed" },
            DeviceChannelDef { id: "CH_DURATION", name: "Duration", description: "lighting.channel.ch_duration" },
            DeviceChannelDef { id: "CH_PROGRAM", name: "Programs", description: "lighting.channel.ch_program" },
        ],
    },
    DeviceTypeDef {
        id: "FOG_MACHINE",
        description: "lighting.deviceType.fogMachine",
        translation_key: "lighting.deviceType.fogMachine",
        channels: &[
            DeviceChannelDef { id: "CH_FOG", name: "Fog", description: "lighting.channel.ch_fog" },
            DeviceChannelDef { id: "CH_FAN", name: "Fan", description: "lighting.channel.ch_fan" },
            DeviceChannelDef { id: "CH_TIMER", name: "Timer", description: "lighting.channel.ch_timer" },
        ],
    },
    DeviceTypeDef {
        id: "HAZER",
        description: "lighting.deviceType.hazer",
        translation_key: "lighting.deviceType.hazer",
        channels: &[
            DeviceChannelDef { id: "CH_OUTPUT", name: "Haze output", description: "lighting.channel.ch_output" },
            DeviceChannelDef { id: "CH_FAN", name: "Fan", description: "lighting.channel.ch_fan" },
            DeviceChannelDef { id: "CH_DENSITY", name: "Density", description: "lighting.channel.ch_density" },
        ],
    },
    DeviceTypeDef {
        id: "CO2",
        description: "lighting.deviceType.co2",
        translation_key: "lighting.deviceType.co2",
        channels: &[
            DeviceChannelDef { id: "CH_FIRE", name: "Fire", description: "lighting.channel.ch_fire" },
            DeviceChannelDef { id: "CH_DURATION", name: "Duration", description: "lighting.channel.ch_duration" },
            DeviceChannelDef { id: "CH_LOCK", name: "Safety", description: "lighting.channel.ch_lock" },
        ],
    },
    DeviceTypeDef {
        id: "SPARKULAR",
        description: "lighting.deviceType.sparkular",
        translation_key: "lighting.deviceType.sparkular",
        channels: &[
            DeviceChannelDef { id: "CH_HEIGHT", name: "Height", description: "lighting.channel.ch_height" },
            DeviceChannelDef { id: "CH_DENSITY", name: "Density", description: "lighting.channel.ch_density" },
            DeviceChannelDef { id: "CH_ENABLE", name: "Enable", description: "lighting.channel.ch_enable" },
            DeviceChannelDef { id: "CH_MODE", name: "Mode", description: "lighting.channel.ch_mode" },
            DeviceChannelDef { id: "CH_LOCK", name: "Safety", description: "lighting.channel.ch_lock" },
        ],
    },
    DeviceTypeDef {
        id: "DMX_FAN",
        description: "lighting.deviceType.dmxFan",
        translation_key: "lighting.deviceType.dmxFan",
        channels: &[
            DeviceChannelDef { id: "CH_SPEED", name: "Speed", description: "lighting.channel.ch_speed" },
            DeviceChannelDef { id: "CH_DIRECTION", name: "Direction", description: "lighting.channel.ch_direction" },
            DeviceChannelDef { id: "CH_PROGRAM", name: "Programs", description: "lighting.channel.ch_program" },
        ],
    },
    DeviceTypeDef {
        id: "PIXEL_BAR",
        description: "lighting.deviceType.pixelBar",
        translation_key: "lighting.deviceType.pixelBar",
        channels: &[
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "lighting.channel.ch_dimmer" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "lighting.channel.ch_strobe" },
            DeviceChannelDef { id: "CH_MACRO", name: "Color macro", description: "lighting.channel.ch_macro" },
            DeviceChannelDef { id: "CH_PIXELS", name: "Pixels RGB", description: "lighting.channel.ch_pixels" },
        ],
    },
    DeviceTypeDef {
        id: "MATRIX_PANEL",
        description: "lighting.deviceType.matrixPanel",
        translation_key: "lighting.deviceType.matrixPanel",
        channels: &[
            DeviceChannelDef { id: "CH_DIMMER", name: "Master dimmer", description: "lighting.channel.ch_dimmer" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "lighting.channel.ch_strobe" },
            DeviceChannelDef { id: "CH_PIXELS", name: "RGB per cell", description: "lighting.channel.ch_pixels" },
        ],
    },
    DeviceTypeDef {
        id: "LASER",
        description: "lighting.deviceType.laser",
        translation_key: "lighting.deviceType.laser",
        channels: &[
            DeviceChannelDef { id: "CH_DIMMER", name: "Dimmer", description: "lighting.channel.ch_dimmer" },
            DeviceChannelDef { id: "CH_STROBE", name: "Strobe", description: "lighting.channel.ch_strobe" },
            DeviceChannelDef { id: "CH_COLOR", name: "Color", description: "lighting.channel.ch_color" },
            DeviceChannelDef { id: "CH_FIGURE", name: "Figure", description: "lighting.channel.ch_figure" },
            DeviceChannelDef { id: "CH_SIZE", name: "Size", description: "lighting.channel.ch_size" },
            DeviceChannelDef { id: "CH_ROTATION", name: "Rotation", description: "lighting.channel.ch_rotation" },
            DeviceChannelDef { id: "CH_MOVE_X", name: "Move X", description: "lighting.channel.ch_move_x" },
            DeviceChannelDef { id: "CH_MOVE_Y", name: "Move Y", description: "lighting.channel.ch_move_y" },
            DeviceChannelDef { id: "CH_PROGRAM", name: "Programs", description: "lighting.channel.ch_program" },
        ],
    },
    DeviceTypeDef {
        id: "DMX_NODE",
        description: "lighting.deviceType.dmxNode",
        translation_key: "lighting.deviceType.dmxNode",
        channels: &[
            DeviceChannelDef { id: "CH_MODE", name: "Mode", description: "lighting.channel.ch_mode" },
            DeviceChannelDef { id: "CH_ADDRESS", name: "Address", description: "lighting.channel.ch_address" },
            DeviceChannelDef { id: "CH_TEST", name: "Test", description: "lighting.channel.ch_test" },
            DeviceChannelDef { id: "CH_STATUS", name: "Status", description: "lighting.channel.ch_status" },
        ],
    },
    DeviceTypeDef {
        id: "DIMMER_PACK",
        description: "lighting.deviceType.dimmerPack",
        translation_key: "lighting.deviceType.dimmerPack",
        channels: &[
            DeviceChannelDef { id: "CH_DIMMER_1", name: "Dimmer 1", description: "lighting.channel.ch_dimmer_1" },
            DeviceChannelDef { id: "CH_DIMMER_2", name: "Dimmer 2", description: "lighting.channel.ch_dimmer_2" },
            DeviceChannelDef { id: "CH_DIMMER_3", name: "Dimmer 3", description: "lighting.channel.ch_dimmer_3" },
            DeviceChannelDef { id: "CH_DIMMER_4", name: "Dimmer 4", description: "lighting.channel.ch_dimmer_4" },
        ],
    },
    DeviceTypeDef {
        id: "RELAY",
        description: "lighting.deviceType.relay",
        translation_key: "lighting.deviceType.relay",
        channels: &[
            DeviceChannelDef { id: "CH_RELAY_1", name: "Relay 1", description: "lighting.channel.ch_relay_1" },
            DeviceChannelDef { id: "CH_RELAY_2", name: "Relay 2", description: "lighting.channel.ch_relay_2" },
            DeviceChannelDef { id: "CH_RELAY_3", name: "Relay 3", description: "lighting.channel.ch_relay_3" },
            DeviceChannelDef { id: "CH_RELAY_4", name: "Relay 4", description: "lighting.channel.ch_relay_4" },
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
            // send i18n key as description so the UI can localize
            description: t.translation_key.to_string(),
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

pub fn default_channels_for_type(kind: &str) -> Option<Vec<DeviceChannel>> {
    device_type_def(kind).map(|def| {
        def.channels
            .iter()
            .enumerate()
            .map(|(idx, ch)| DeviceChannel {
                key: idx as u32,
                // initialize name with channel id so the UI can later rename it
                name: Some(ch.id.to_string()),
            })
            .collect()
    })
}
