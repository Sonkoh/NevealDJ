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
        description: "lighting.channel.ch_dimmer"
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
    }
} as const

// Union automática de todos los canales
export type ChannelType = (typeof Channels)[keyof typeof Channels]
