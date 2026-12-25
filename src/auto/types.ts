/** Autoshow: manual controls, show types, palettes, scenes and the live report sent to the UI. */

export type ShowType = "techno" | "house" | "festival" | "dnb" | "urban" | "concert" | "wedding" | "lounge";
export type Moment = "auto" | "warmup" | "build" | "peak" | "release" | "closing";
export type RoleId = "heads" | "wash" | "pixels" | "strobes" | "blinders" | "lasers" | "screens" | "smoke";
export const ROLES: readonly RoleId[] = ["heads", "wash", "pixels", "strobes", "blinders", "lasers", "screens", "smoke"];

/**
 * manual sliders, all 0..1. focus: 0 = the stage, 1 = the audience. colorVar: 0 = always the first colour of the
 * palette, 0.5 = the whole palette, above 0.7 the program may also change to other palettes. symmetry: share of the
 * scenes whose right half mirrors the left one. ambient: mean level of the lights that fill the room, on top of the show.
 * few: how often only two or three beams stay on and travel.
 * melt: how often the light passes slowly from some lights to others.
 * riff: how often the lights play a repeated two-bar sentence written on the accents of the song.
 */
export const KNOBS = ["intensity", "brightness", "darkness", "speed", "sync", "inhuman", "repeat", "focus", "symmetry", "ambient", "few", "melt", "riff", "colorVar", "colorRate", "contrast", "strobe", "blinder", "haze"] as const;
export type Knob = (typeof KNOBS)[number];

export interface AutoParams extends Record<Knob, number> {
  type: ShowType;
  moment: Moment;
  /** the scene fader, 0 = still .. 1 = wild; null = it follows the music */
  heat: number | null;
  /** planned length of the show in minutes (drives the automatic moment and the energy arc) */
  duration: number;
  palette: string;
  /** used when palette = "custom" */
  colors: string[];
  /** highest number of whole-room flashes per second */
  flashLimit: number;
  /** input gain is automatic; this shifts how easily the show reacts (0..1) */
  sensitivity: number;
  /** ms added to the light (positive = lights later) to line it up with the PA */
  latency: number;
  roles: Record<RoleId, boolean>;
  /** open air: beams may go to the sky. Indoors the lights up high never point above themselves */
  outdoor: boolean;
  /** remember the songs it hears and use them to know what comes next */
  learn: boolean;
  /** AUTO: the music moves the controls, except the ones that the user has taken */
  auto: boolean;
  mine: Knob[];
}

/** one light scene: everything the renderer needs to redraw it (the "preset" the program creates by itself) */
export interface Scene {
  id: string;
  /** musical situation it was made for */
  section: SceneSection;
  seed: number;
  /** pattern of the intensity in space and time */
  dim: DimPattern;
  dim2: DimPattern;
  /** steps per beat of the pattern (0.25 = one per bar .. 8) */
  rate: number;
  /** pulse length 0..1 */
  duty: number;
  form: Formation;
  /** beats per movement cycle */
  cycle: number;
  spread: number;
  color: ColorMode;
  /** which roles carry the scene (others stay dark or low) */
  lead: number;
  mirror: boolean;
  gobo: number;
  zoom: number;
  /** sequence of the book that it plays (cues.ts); absent = the one of its seed */
  story?: number;
  pinned?: boolean;
  used?: number;
}
export type SceneSection = "calm" | "groove" | "build" | "drop" | "break";
export const DIMS = ["solid", "breathe", "pulse", "chase", "center", "alternate", "sparkle", "spectrum", "plane", "sphere", "neural"] as const;
export type DimPattern = (typeof DIMS)[number];
export const FORMS = ["fan", "cross", "sky", "sweep", "circle", "wave", "focus", "vortex", "lattice", "orbit", "neural"] as const;
export type Formation = (typeof FORMS)[number];
export const COLOR_MODES = ["mono", "roles", "alternate", "gradient", "travel", "neural"] as const;
export type ColorMode = (typeof COLOR_MODES)[number];
/** first index of the patterns a human operator could not run by hand */
export const HUMAN_DIMS = 7;
export const HUMAN_FORMS = 6;
export const HUMAN_COLORS = 4;

/** what is stored in the show file */
export interface AutoshowDoc {
  params: AutoParams;
  scenes: Scene[];
  /** learned weights of the taste network */
  taste?: number[];
}

export type SuggestionId =
  | "noSignal" | "clipping" | "fatigue" | "flat" | "tooDark" | "moreIntensity" | "lessIntensity" | "momentPeak" | "momentRelease"
  | "closing" | "inhumanUp" | "inhumanDown" | "newColors" | "vocals" | "looseTempo" | "tightSync" | "repeatDown" | "repeatUp" | "slower" | "focusCrowd" | "focusStage" | "roomUp";

export interface Suggestion {
  id: SuggestionId;
  level: "info" | "advice" | "alert";
  /** the change it proposes; absent = only a warning */
  change?: Partial<AutoParams>;
  /** numbers for the text */
  args: Record<string, number | string>;
}

/** live state for the UI (about 15 per second) */
export interface AutoReport {
  running: boolean;
  signal: boolean;
  db: number;
  clip: boolean;
  bands: Float32Array;
  hits: [number, number, number];
  bpm: number;
  confidence: number;
  beat: number; // 0..3 in the bar
  beatPhase: number;
  bar: number; // bar inside the phrase of 8
  section: string;
  sections: number[];
  /** beats until an expected drop, 0 = none expected */
  dropIn: number;
  /** the drop is known from an earlier time, not guessed */
  dropSure: boolean;
  /** how sure it is when it is a guess, 0..1 */
  dropP: number;
  /** 0..1 club music, with build-ups and drops; and the kind of music it hears, null while it is not clear */
  club: number;
  kind: ShowType | null;
  /** what the program remembers of the music, and whether it knows what is playing */
  memory: { minutes: number; state: "off" | "learning" | "maybe" | "known" };
  audio: Record<AudioKey, number>;
  show: Record<ShowKey, number>;
  elapsed: number;
  moment: Exclude<Moment, "auto">;
  sceneId: string;
  /** name of the look of the book on stage, "" = the scene is an invention of the program */
  look: string;
  scene: Scene | null;
  recalled: boolean;
  /** claps lead the light now */
  clapping: boolean;
  /** lights of the running "few lights" moment, 0 = the whole rig plays */
  few: number;
  /** the scene fader now */
  heat: number;
  /** the scene is locked by hand */
  locked: boolean;
  /** the lights are still until the operator lets them go */
  paused: boolean;
  /** where AUTO has the controls now, null when it is off */
  knobs: Record<Knob, number> | null;
  /** the light is passing slowly from some lights to others */
  melt: boolean;
  /** a sentence is being played */
  riff: boolean;
  blackout: boolean;
  palette: string[];
  suggestions: Suggestion[];
  /** last ~2 min: energy, darkness, section (one point per second) */
  history: Float32Array;
  lit: number;
  drops: number;
}
export const AUDIO_KEYS = ["energy", "tension", "drop", "robotic", "rhythmic", "melodic", "vocal", "aggressive", "bass", "brightness", "density", "repetition", "syncopation"] as const;
export type AudioKey = (typeof AUDIO_KEYS)[number];
export const SHOW_KEYS = ["energy", "arc", "tension", "reserve", "fatigue", "novelty", "contrast", "darkness", "room", "variety"] as const;
export type ShowKey = (typeof SHOW_KEYS)[number];

export const PALETTES: Record<string, string[]> = {
  ice: ["#1040ff", "#00d0ff", "#ffffff"],
  inferno: ["#ff1000", "#ff5a00", "#ffb000"],
  neon: ["#ff00a0", "#00f0ff", "#7a00ff"],
  acid: ["#30ff00", "#d0ff00", "#00ffa0"],
  ultraviolet: ["#5000ff", "#a000ff", "#ff00d0"],
  ocean: ["#0030ff", "#00a0c0", "#00ffb0"],
  sunset: ["#ff3000", "#ff0070", "#7000ff"],
  tropical: ["#ff00c0", "#ffa000", "#00e0a0"],
  romantic: ["#ff8a3a", "#ff4f6a", "#ffd2a0"],
  gold: ["#ff9a20", "#ffc870", "#fff0d8"],
  mono: ["#ffffff", "#cfe0ff", "#ffe6c8"],
  blood: ["#ff0000", "#ffffff", "#c00010"],
};
/** what each palette wears in the calm parts of a song when the program chooses: far from it, so that its return is felt */
export const CALM_SIDE: Record<string, string[]> = {
  ice: ["#6a20ff", "#a040ff"], inferno: ["#3a20ff", "#0070ff"], neon: ["#5a20ff", "#0050ff"], acid: ["#0070ff", "#00b0c0"],
  ultraviolet: ["#0060ff", "#00c0ff"], ocean: ["#8030ff", "#0040ff"], sunset: ["#5a20ff", "#1040ff"], tropical: ["#00b0a0", "#0070ff"],
  romantic: ["#ff8a3a", "#ffd2a0"], gold: ["#ff5a30", "#ffb060"], mono: ["#3070ff", "#cfe0ff"], blood: ["#0060ff", "#00b0ff"],
};

type Tuning = Partial<AutoParams> & { bpm: number };
export const SHOW_TYPES: Record<ShowType, Tuning> = {
  techno: { bpm: 132, few: 0.6, melt: 0.4, riff: 0.75, symmetry: 0.6, ambient: 0.05, colorVar: 0.35, focus: 0.6, intensity: 0.7, brightness: 0.8, darkness: 0.65, speed: 0.5, sync: 0.95, inhuman: 0.75, repeat: 0.35, colorRate: 0.15, contrast: 0.85, strobe: 0.5, blinder: 0.3, haze: 0.6, palette: "blood" },
  house: { bpm: 123, few: 0.4, melt: 0.55, riff: 0.75, symmetry: 0.6, ambient: 0.35, colorVar: 0.6, focus: 0.55, intensity: 0.6, brightness: 0.8, darkness: 0.4, speed: 0.45, sync: 0.8, inhuman: 0.5, repeat: 0.4, colorRate: 0.4, contrast: 0.6, strobe: 0.25, blinder: 0.3, haze: 0.5, palette: "sunset" },
  festival: { bpm: 128, few: 0.5, melt: 0.5, riff: 0.8, symmetry: 0.75, ambient: 0.15, colorVar: 0.85, focus: 0.65, intensity: 0.9, brightness: 1, darkness: 0.35, speed: 0.7, sync: 0.95, inhuman: 0.8, repeat: 0.45, colorRate: 0.5, contrast: 0.85, strobe: 0.6, blinder: 0.8, haze: 0.6, palette: "neon" },
  dnb: { bpm: 173, few: 0.45, melt: 0.35, riff: 0.85, symmetry: 0.5, ambient: 0.1, colorVar: 0.6, focus: 0.65, intensity: 0.85, brightness: 0.9, darkness: 0.5, speed: 0.8, sync: 0.95, inhuman: 0.85, repeat: 0.3, colorRate: 0.4, contrast: 0.85, strobe: 0.6, blinder: 0.4, haze: 0.5, palette: "acid" },
  urban: { bpm: 95, few: 0.35, melt: 0.45, riff: 0.85, symmetry: 0.55, ambient: 0.4, colorVar: 0.75, focus: 0.55, intensity: 0.7, brightness: 0.9, darkness: 0.35, speed: 0.5, sync: 0.8, inhuman: 0.45, repeat: 0.5, colorRate: 0.5, contrast: 0.6, strobe: 0.3, blinder: 0.5, haze: 0.4, palette: "tropical" },
  concert: { bpm: 118, few: 0.6, melt: 0.65, riff: 0.7, symmetry: 0.75, ambient: 0.15, colorVar: 0.5, focus: 0.25, intensity: 0.7, brightness: 0.9, darkness: 0.45, speed: 0.4, sync: 0.7, inhuman: 0.35, repeat: 0.65, colorRate: 0.3, contrast: 0.7, strobe: 0.25, blinder: 0.6, haze: 0.5, palette: "inferno" },
  wedding: { bpm: 115, few: 0.15, melt: 0.6, riff: 0.2, symmetry: 0.7, ambient: 0.6, colorVar: 0.4, focus: 0.45, intensity: 0.45, brightness: 0.8, darkness: 0.15, speed: 0.25, sync: 0.2, inhuman: 0.1, repeat: 0.6, colorRate: 0.3, contrast: 0.25, strobe: 0, blinder: 0.05, haze: 0.15, palette: "romantic" },
  lounge: { bpm: 105, few: 0.5, melt: 0.8, riff: 0.35, symmetry: 0.4, ambient: 0.35, colorVar: 0.4, focus: 0.4, intensity: 0.3, brightness: 0.55, darkness: 0.5, speed: 0.15, sync: 0.15, inhuman: 0.4, repeat: 0.4, colorRate: 0.25, contrast: 0.2, strobe: 0, blinder: 0, haze: 0.3, palette: "ocean" },
};

const BASE: AutoParams = {
  type: "house", heat: null, moment: "auto", duration: 120, palette: "sunset", colors: ["#ff0040", "#0060ff", "#ffffff"],
  focus: 0.5, symmetry: 0.6, ambient: 0.2, few: 0.45, melt: 0.5, riff: 0.75, colorVar: 0.5, intensity: 0.6, brightness: 0.8, darkness: 0.4, speed: 0.45, sync: 0.8, inhuman: 0.5, repeat: 0.4, colorRate: 0.4, contrast: 0.6, strobe: 0.25, blinder: 0.3, haze: 0.5,
  flashLimit: 4, sensitivity: 0.5, latency: 0,
  // lasers need a safe installation, so they only join when the operator says so
  roles: { heads: true, wash: true, pixels: true, strobes: true, blinders: true, lasers: false, screens: true, smoke: true },
  outdoor: false,
  learn: true,
  auto: false, mine: [],
};

/** controls after choosing a show type (keeps what belongs to the venue: roles, latency, limits, duration) */
export function applyShowType(p: AutoParams, type: ShowType): AutoParams {
  const { bpm: _, ...t } = SHOW_TYPES[type];
  return { ...p, ...t, type };
}
export const defaultParams = (): AutoParams => applyShowType({ ...BASE, roles: { ...BASE.roles }, colors: [...BASE.colors] }, "festival");

const num = (v: unknown, d: number, a = 0, b = 1): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d);

/** tolerant reader for show files */
export function normalizeDoc(raw: unknown): AutoshowDoc {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<AutoshowDoc>;
  const p = (o.params && typeof o.params === "object" ? o.params : {}) as Partial<AutoParams>;
  // controls missing in an older file take the value of its show type
  const d = p.type && Object.hasOwn(SHOW_TYPES, p.type) ? applyShowType(defaultParams(), p.type) : defaultParams();
  const out: AutoParams = { ...d };
  for (const k of KNOBS) out[k] = num(p[k], d[k]);
  if (p.type && Object.hasOwn(SHOW_TYPES, p.type)) out.type = p.type;
  if (p.moment && ["auto", "warmup", "build", "peak", "release", "closing"].includes(p.moment)) out.moment = p.moment;
  if (typeof p.heat === "number") out.heat = num(p.heat, 0.5);
  if (typeof p.palette === "string" && (Object.hasOwn(PALETTES, p.palette) || p.palette === "custom" || p.palette === "auto")) out.palette = p.palette;
  if (Array.isArray(p.colors)) {
    const c = p.colors.filter((x) => typeof x === "string" && /^#[0-9a-f]{6}$/i.test(x)).slice(0, 5);
    if (c.length) out.colors = c;
  }
  out.duration = num(p.duration, d.duration, 5, 1440);
  out.flashLimit = num(p.flashLimit, d.flashLimit, 1, 10);
  out.sensitivity = num(p.sensitivity, d.sensitivity);
  out.latency = num(p.latency, d.latency, -200, 500);
  out.outdoor = p.outdoor === true;
  out.learn = p.learn !== false;
  out.auto = p.auto === true;
  out.mine = Array.isArray(p.mine) ? KNOBS.filter((k) => p.mine!.includes(k)) : [];
  out.roles = { ...d.roles };
  for (const r of ROLES) if (typeof p.roles?.[r] === "boolean") out.roles[r] = p.roles[r];
  const scenes = (Array.isArray(o.scenes) ? o.scenes : []).filter(validScene).slice(0, MAX_SCENES);
  const taste = Array.isArray(o.taste) && o.taste.every((x) => Number.isFinite(x)) ? o.taste : undefined;
  return { params: out, scenes, ...(taste ? { taste } : {}) };
}
export const MAX_SCENES = 32;
export const SCENE_SECTIONS: readonly SceneSection[] = ["calm", "groove", "build", "drop", "break"];

function validScene(s: Scene): boolean {
  return !!s && typeof s.id === "string" && (s.story === undefined || (Number.isInteger(s.story) && s.story >= 0)) && SCENE_SECTIONS.includes(s.section) && DIMS.includes(s.dim) && DIMS.includes(s.dim2) && FORMS.includes(s.form) && COLOR_MODES.includes(s.color) &&
    [s.seed, s.rate, s.duty, s.cycle, s.spread, s.lead, s.gobo, s.zoom].every((v) => Number.isFinite(v)) && s.rate > 0 && s.cycle > 0;
}
