import type { CueList, Show } from "./types.ts";

export const uid = (): string => crypto.randomUUID();

export function createEmptyShow(name = "Nuevo show"): Show {
  return {
    format: "neveal3",
    version: 1,
    name,
    profiles: {},
    fixtures: [],
    stage: [
      { id: uid(), type: "floor", name: "Piso", transform: { position: [0, 0, 0], rotation: [0, 0, 0] }, params: { w: 40, d: 40 }, color: "#1b1d22" },
    ],
    groups: [],
    presets: [],
    cuelists: [],
    executors: [],
    launcher: [],
    media: [],
    mediaBanks: [],
    screenBanks: {},
    outputs: [],
    pixelMaps: [],
    settings: {
      dmx: { outputs: [], rate: 40 },
      haze: 0.15,
      bpm: 128,
      grandMaster: 1,
      quality: "high",
      language: "es",
    },
  };
}

export function createCueList(name: string): CueList {
  return {
    id: uid(),
    name,
    cues: [],
    mode: "sequence",
    chase: { rate: 2, bpmSync: false, beats: 1, fade: 0 },
    loop: false,
    offFade: 1,
    priority: 0,
  };
}
