/**
 * Show document: everything that is saved in a .neveal file. Immutable updates only
 * (the store replaces objects; undo/redo keeps references to previous documents).
 * All positions are metres, Y up, right-handed (three.js convention). Rotations are Euler XYZ degrees.
 */

import type { AutoshowDoc } from "../auto/types.ts";
import type { PlannerDoc } from "../planner/types.ts";

export type Vec3 = [number, number, number];

export interface Transform {
  position: Vec3;
  rotation: Vec3; // degrees, Euler order XYZ
  scale?: Vec3;
}

// ------------------------------------------------------------------ patch

export interface Fixture {
  id: string; // uuid
  /** user fixture number ("FID"), unique, used for keyboard selection */
  fid: number;
  name: string;
  profileId: string; // key into Show.profiles
  mode: string; // ProfileMode.name
  /** DMX universe, 1-based. 0 = unpatched (virtual / visual only) */
  universe: number;
  /** DMX start address 1..512 */
  address: number;
  transform: Transform;
  /** id of the StageObject this fixture hangs on (truss) - informational, transform stays world space */
  parentId?: string;
  invertPan?: boolean;
  invertTilt?: boolean;
  swapPanTilt?: boolean;
  /** optional UI colour tag */
  tag?: string;
  /** aim calibration against the real room; only valid while `transform` is still the pose it produced */
  calib?: FixtureCalib;
}

/** with this pan / tilt (degrees, as programmed) the real beam hits `at` */
export interface CalibPoint {
  at: Vec3;
  pan: number;
  tilt: number;
}
export interface FixtureCalib {
  /** the pose as drawn, before correcting it */
  drawn: Transform;
  /** the corrected pose */
  pose: Transform;
  points: CalibPoint[];
  /** mean miss in metres before / after */
  before: number;
  after: number;
}

// ------------------------------------------------------------------ stage

export type StageObjectType =
  | "floor" // ground plane area (w, d)
  | "deck" // stage platform (w, d, h) with legs
  | "truss" // straight truss segment (length, section: "box30" | "box40" | "tri30")
  | "truss-tower" // vertical truss tower (height)
  | "screen" // LED screen / projection surface (w, h, pixelPitch, curvature...)
  | "wall" // solid box wall / backdrop (w, h, d)
  | "box" // generic box (w, h, d)
  | "cylinder" // generic cylinder (r, h)
  | "stairs" // (w, d, h, steps)
  | "person" // human silhouette for scale / audience (count for crowd arrays)
  | "crowd" // audience block (w, d, density)
  | "dj-booth" // simple table (w, d, h)
  | "speaker" // line array / speaker stack (h)
  | "area"; // where the light show happens: Autoshow only aims inside it (w, d, h). Drawn as lines, not a solid

export interface StageObject {
  id: string;
  type: StageObjectType;
  name: string;
  transform: Transform;
  /** type specific numeric/string params, see StageObjectType comments */
  params: Record<string, number | string | boolean>;
  /** base colour hex for the surface */
  color?: string;
  locked?: boolean;
  hidden?: boolean;
  groupId?: string; // optional stage-object grouping for the builder
}

// ------------------------------------------------------------------ programming

export interface Group {
  id: string;
  name: string;
  /** ordered fixture ids (order = selection order for effects/fans) */
  fixtureIds: string[];
  color?: string;
}

/** Values for one element: attribute id (number, as string key in JSON) -> value */
export type ElementValues = Record<number, number>;
/** fixtureId -> element index (0 = master, 1.. pixels) -> attribute values */
export type FixtureValues = Record<string, Record<number, ElementValues>>;

export type PresetFamily = "intensity" | "color" | "position" | "beam" | "gobo" | "fx" | "all";

export interface Preset {
  id: string;
  name: string;
  family: PresetFamily;
  /** universal values applied to any fixture/element that has the attributes */
  universal?: ElementValues;
  /** per fixture values (recorded from programmer) */
  perFixture?: FixtureValues;
  /** UI swatch colour (colour presets) */
  swatch?: string;
}

export type Waveform = "sine" | "cosine" | "triangle" | "saw" | "ramp" | "square" | "pulse" | "random" | "step" | "smooth-random" | "bounce";

export interface EffectLayer {
  /** logical attribute id the layer drives. Special: use A.ColorR with `colors` for a colour layer */
  attr: number;
  wave: Waveform;
  /** abs: value = low + (high-low)*w ; rel: value = base + size*(w*2-1)/2 (centred on base) */
  mode: "abs" | "rel";
  low: number;
  high: number;
  /** relative size for mode=rel (in attribute units) */
  size: number;
  /** layer phase offset in degrees (e.g. tilt layer of a circle = 90) */
  phase: number;
  /** duty cycle 0..1 for square/pulse */
  duty: number;
  /** cycle multiplier relative to the effect rate (default 1), e.g. 2 for the tilt layer of a figure 8 */
  freq?: number;
  /** colour layer: list of linear RGB colours the effect steps/fades through */
  colors?: [number, number, number][];
  /** colour layer: fade between colours (true) or hard step (false) */
  colorFade?: boolean;
}

export type SpreadMode = "order" | "x" | "z" | "y" | "radial" | "random";

export interface EffectInstance {
  id: string;
  name: string;
  /** template id this came from (EFFECT_TEMPLATES), informational */
  templateId?: string;
  /** ordered target fixtures; elements of multi-element fixtures are spread individually when `perElement` */
  fixtureIds: string[];
  perElement?: boolean;
  layers: EffectLayer[];
  rate: { mode: "hz" | "bpm"; hz: number; beats: number /* cycle length in beats when bpm-synced */ };
  spread: {
    mode: SpreadMode;
    phaseStart: number; // degrees
    phaseEnd: number; // degrees
    blocks: number; // consecutive fixtures sharing the same phase (1 = none)
    groups: number; // phase pattern repeats every N fixtures (0 = whole selection)
    wings: number; // mirror count (0/1 = none, 2 = symmetric)
  };
  /** 0..1 master size multiplier */
  size: number;
  /** fade in/out time in seconds when started/stopped */
  fade: number;
}

export interface Cue {
  id: string;
  number: number; // 1, 1.5, 2 ...
  name: string;
  fade: number; // seconds
  delay: number; // seconds
  /** auto-follow: "manual" waits for GO, "follow" goes after previous cue completes, "wait" after followTime */
  trigger: "manual" | "follow" | "wait";
  followTime: number;
  values: FixtureValues;
  effects: EffectInstance[];
  /** explicitly release these (fixtureId -> attr ids) so tracking stops for them */
  releases?: Record<string, number[]>;
}

export interface CueList {
  id: string;
  name: string;
  cues: Cue[];
  /** sequence: tracking cue list; chase: steps loop automatically at chaseRate */
  mode: "sequence" | "chase";
  chase: { rate: number /* steps per second */; bpmSync: boolean; beats: number; fade: number /* 0..1 of step */ };
  loop: boolean;
  /** off-time fade when released */
  offFade: number;
  priority: number; // higher wins for LTP when equal activation order... (0 default)
  color?: string;
}

/** Physical-ish controls: faders with buttons (executors) and the cue launcher grid. */
export interface Executor {
  id: string;
  page: number; // 1-based
  slot: number; // 1-based position on the page
  cuelistId: string;
  faderFn: "master" | "xfade" | "speed" | "none";
  buttons: ("go" | "back" | "flash" | "toggle" | "off" | "pause")[];
}

export interface LauncherCell {
  row: number;
  col: number;
  /** what the cell fires */
  action: { kind: "cuelist"; cuelistId: string; mode: "toggle" | "flash" | "go" } | { kind: "preset"; presetId: string; groupId?: string } | { kind: "effect"; effect: EffectInstance };
  label?: string;
  color?: string;
}

// ------------------------------------------------------------------ media / screens

export interface MediaItem {
  id: string;
  name: string;
  kind: "video" | "image" | "generator";
  /** file path (desktop) or object URL (browser session) for video/image */
  src?: string;
  /** generator id (see media module) and its params */
  generator?: string;
  params?: Record<string, number | string>;
}

export interface MediaBank {
  id: string;
  name: string;
  /** clip index k (1-based, as A.MediaClip) -> media item id */
  clips: string[];
}

export interface ScreenOutput {
  id: string;
  name: string;
  /** which screen objects are composed into this output */
  screenIds: string[];
  /** monitor name/index the fullscreen output window opens on */
  monitor?: string;
  width: number;
  height: number;
  enabled: boolean;
}

export interface PixelMap {
  id: string;
  name: string;
  /** source: a screen's content or a media layer */
  source: { kind: "screen"; screenId: string } | { kind: "media"; mediaId: string };
  /** fixtures whose pixel elements sample the source by their projected position */
  fixtureIds: string[];
  /** projection plane: "front" (XY), "top" (XZ) */
  projection: "front" | "top";
  /** world rect mapped to the full source image [minA, minB, maxA, maxB] */
  rect: [number, number, number, number];
  intensity: number; // 0..1 mix
  enabled: boolean;
}

// ------------------------------------------------------------------ settings

export type DmxOutputKind = "enttec-pro" | "open-dmx" | "artnet" | "sacn";

export interface DmxOutput {
  id: string;
  kind: DmxOutputKind;
  enabled: boolean;
  /** show universe (1-based) sent by this output */
  universe: number;
  /** enttec-pro / open-dmx: serial port name (COM3...) */
  port?: string;
  /** artnet/sacn: destination IP (artnet broadcast e.g. 2.255.255.255, sacn multicast when empty) */
  host?: string;
  /** artnet: net/subnet/universe packed 15-bit port address; sacn: universe number */
  remoteUniverse?: number;
}

export interface ShowSettings {
  dmx: { outputs: DmxOutput[]; rate: number /* Hz, default 40 */ };
  /** global haze density 0..1 added everywhere (ambient haze) */
  haze: number;
  bpm: number;
  grandMaster: number;
  /** visual quality preset */
  quality: "low" | "medium" | "high" | "ultra";
  /** units for UI */
  language: "es" | "en";
  camera?: { position: Vec3; target: Vec3 };
}

export interface Show {
  format: "neveal3";
  version: 1;
  name: string;
  /** raw OFL json by profile id; embedded so show files are portable */
  profiles: Record<string, unknown>;
  fixtures: Fixture[];
  stage: StageObject[];
  groups: Group[];
  presets: Preset[];
  cuelists: CueList[];
  executors: Executor[];
  launcher: LauncherCell[];
  media: MediaItem[];
  mediaBanks: MediaBank[];
  /** screen StageObject id -> media bank id */
  screenBanks: Record<string, string>;
  outputs: ScreenOutput[];
  pixelMaps: PixelMap[];
  settings: ShowSettings;
  /** room planner draft: room, unpositioned inventory, goal and what the last proposal created */
  planner?: PlannerDoc;
  /** known points of the room used to calibrate the aim (besides the stage corners) */
  calibPoints?: { id: string; name: string; at: Vec3 }[];
  /** Autoshow: manual controls, scenes the program created and what it learned from the operator */
  autoshow?: AutoshowDoc;
  /**
   * RESERVED for the future track-sync feature (tracklist analysis -> auto generated shows synced
   * to incoming audio). Do not use yet; keep the key so files stay forward compatible.
   */
  tracks?: unknown;
}
