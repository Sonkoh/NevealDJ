export interface ChannelT {
    id: string
    name: string
    description: string
}

export const Channels = {
    None: {
        id: "CH_NONE",
        name: "lighting.channelName.ch_none",
        description: "lighting.channel.ch_none"
    },
    Dimmer: {
        id: "CH_DIMMER",
        name: "lighting.channelName.ch_dimmer",
        description: "lighting.channel.ch_dimmer",
    },
    Red: {
        id: "CH_RED",
        name: "lighting.channelName.ch_red",
        description: "lighting.channel.ch_red"
    },
    Green: {
        id: "CH_GREEN",
        name: "lighting.channelName.ch_green",
        description: "lighting.channel.ch_green"
    },
    Blue: {
        id: "CH_BLUE",
        name: "lighting.channelName.ch_blue",
        description: "lighting.channel.ch_blue"
    },
    White: {
        id: "CH_WHITE",
        name: "lighting.channelName.ch_white",
        description: "lighting.channel.ch_white"
    },
    Ambar: {
        id: "CH_AMBAR",
        name: "lighting.channelName.ch_ambar",
        description: "lighting.channel.ch_ambar"
    },
    UV: {
        id: "CH_UV",
        name: "lighting.channelName.ch_uv",
        description: "lighting.channel.ch_uv"
    },
    Strobe: {
        id: "CH_STROBE",
        name: "lighting.channelName.ch_strobe",
        description: "lighting.channel.ch_strobe"
    },

    Pan: {
        id: "CH_PAN",
        name: "Pan",
        description: "Controls the horizontal movement of the head."
    },
    PanFine: {
        id: "CH_PAN_FINE",
        name: "Pan Fine",
        description: "Fine adjustment of the horizontal movement (16-bit precision)."
    },
    Tilt: {
        id: "CH_TILT",
        name: "Tilt",
        description: "Controls the vertical movement of the head."
    },
    TiltFine: {
        id: "CH_TILT_FINE",
        name: "Tilt Fine",
        description: "Fine adjustment of the vertical movement (16-bit precision)."
    },
    PanTiltSpeed: {
        id: "CH_PAN_TILT_SPEED",
        name: "Pan/Tilt Speed",
        description: "Adjusts the movement speed of pan and tilt motors."
    },
    Color: {
        id: "CH_COLOR",
        name: "Color Wheel",
        description: "Controls the color wheel position and color selection."
    },
    Gobo: {
        id: "CH_GOBO",
        name: "Gobo Wheel",
        description: "Selects gobos (fixed patterns) if the fixture includes them."
    },
    GoboShake: {
        id: "CH_GOBO_SHAKE",
        name: "Gobo Shake",
        description: "Adds shake or vibration effect to the selected gobo."
    },
    Prism: {
        id: "CH_PRISM",
        name: "Prism",
        description: "Enables and selects the prism effect."
    },
    PrismRotation: {
        id: "CH_PRISM_ROTATION",
        name: "Prism Rotation",
        description: "Controls the rotation speed and direction of the prism."
    },
    Focus: {
        id: "CH_FOCUS",
        name: "Focus",
        description: "Adjusts the sharpness of the beam."
    },

} as const

// Union automática de todos los canales
export type ChannelType = (typeof Channels)[keyof typeof Channels]
