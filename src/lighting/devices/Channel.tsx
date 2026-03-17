export interface ChannelT {
    id: string
    name: string
    description: string
}

export const Channels = {
    None: {
        id: "NONE",
        name: "lighting.channelName.none",
        description: "lighting.channel.none"
    },
    Dimmer: {
        id: "DIMMER",
        name: "lighting.channelName.dimmer",
        description: "lighting.channel.dimmer"
    },
    Red: {
        id: "RED",
        name: "lighting.channelName.red",
        description: "lighting.channel.red"
    },
    Green: {
        id: "GREEN",
        name: "lighting.channelName.green",
        description: "lighting.channel.green"
    },
    Blue: {
        id: "BLUE",
        name: "lighting.channelName.blue",
        description: "lighting.channel.blue"
    },
    White: {
        id: "WHITE",
        name: "lighting.channelName.white",
        description: "lighting.channel.white"
    },
    Ambar: {
        id: "AMBAR",
        name: "lighting.channelName.ambar",
        description: "lighting.channel.ambar"
    },
    UV: {
        id: "UV",
        name: "lighting.channelName.uv",
        description: "lighting.channel.uv"
    },
    Strobe: {
        id: "STROBE",
        name: "lighting.channelName.strobe",
        description: "lighting.channel.strobe"
    },
    Pan: {
        id: "PAN",
        name: "lighting.channelName.strobe",
        description: "lighting.channel.strobe"
    },
    Tilt: {
        id: "TILT",
        name: "lighting.channelName.strobe",
        description: "lighting.channel.strobe"
    },
    Color: {
        id: "COLOR",
        name: "lighting.channelName.strobe",
        description: "lighting.channel.strobe"
    }
} as const

export type ChannelType = (typeof Channels)[keyof typeof Channels]