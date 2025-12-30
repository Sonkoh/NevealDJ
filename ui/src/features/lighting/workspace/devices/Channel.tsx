export interface ChannelT {
    id: string
    name: string
    description: string
}

export const Channels = {
    None: {
        id: "CH_NONE",
        name: "None",
        description: "Unsupported channel"
    },
    Dimmer: {
        id: "CH_DIMMER",
        name: "Dimmer",
        description: "Intensidad global del fixture."
    },
    Red: {
        id: "CH_RED",
        name: "Red",
        description: "Control del canal rojo LED."
    },
    Green: {
        id: "CH_GREEN",
        name: "Green",
        description: "Control del canal verde LED."
    },
    Blue: {
        id: "CH_BLUE",
        name: "Blue",
        description: "Control del canal azul LED."
    },
    White: {
        id: "CH_WHITE",
        name: "White",
        description: "Control del canal blanco LED."
    },
    Ambar: {
        id: "CH_AMBAR",
        name: "Ambar",
        description: "Control del canal ambar LED."
    },
    UV: {
        id: "CH_UV",
        name: "UV",
        description: "Control del canal UV LED."
    },
    Strobe: {
        id: "CH_STROBE",
        name: "Strobe",
        description: "Flash electrónico de lento a rápido."
    }
} as const

// Union automática de todos los canales
export type ChannelType = (typeof Channels)[keyof typeof Channels]
