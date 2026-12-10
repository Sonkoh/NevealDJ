/**
 * Fixture profiles.
 *
 * Source format = Open Fixture Library (OFL) JSON (https://github.com/OpenLightingProject/open-fixture-library,
 * MIT). Built-in Neveal generic fixtures are also written in OFL format, so ONE parser handles all.
 * The raw OFL JSON is stored inside show files (portable shows); `parseOfl()` (ofl.ts) turns it
 * into the normalized `FixtureProfile` below, which everything else uses.
 */

/** Visual model family chosen by the 3D renderer (procedural geometry, scaled to physical dims). */
export type VisualKind =
  | "moving-head" // base + yoke + head
  | "scanner" // body + moving mirror
  | "par" // round can, fixed (user aims it)
  | "wash-bar" // fixed bar / batten without per-pixel control
  | "pixel-bar" // linear multi-cell bar (matrix 1D)
  | "matrix" // 2D cell grid / blinder matrix
  | "strobe" // rectangular strobe
  | "blinder" // 2/4/8 cell audience blinder
  | "flower" // derby / flower / moonflower - many narrow spinning beams
  | "laser"
  | "smoke" // smoke / fog machine (bursts)
  | "hazer" // continuous haze
  | "fan"
  | "dimmer" // conventional (halogen PAR can / fresnel)
  | "screen" // LED screen virtual fixture (Neveal)
  | "generic";

export type LightSource = "led" | "discharge" | "halogen" | "laser" | "none";

export interface WheelSlot {
  type: string; // Open | Closed | Color | Gobo | Prism | Iris | Frost | AnimationGoboStart | ...
  name?: string;
  colors?: string[]; // hex
  colorTemperature?: number; // K
  facets?: number; // prism
  /** stable 1..15 index to pick a procedural gobo image (0 = open) */
  goboHash?: number;
}

export interface Wheel {
  name: string;
  slots: WheelSlot[]; // OFL slot numbers are 1-based: slots[slotNumber-1]
}

/**
 * Parsed OFL capability with entities resolved to numbers.
 * Speeds: rotation speeds are in rev/s signed (+CW); keywords "slow"/"fast" mapped to 0.1/2 rev/s,
 * "stop" = 0. Strobe speeds in Hz ("slow" = 1Hz, "fast" = 20Hz). Percentages as 0..1.
 */
export interface Capability {
  /** inclusive DMX range in the channel's full resolution (8-bit: 0..255, 16-bit: 0..65535) */
  dmxStart: number;
  dmxEnd: number;
  type: string; // OFL capability type
  // ---- type-specific fields (start/end pairs; equal when the OFL used a single value) ----
  angle?: [number, number]; // Pan/Tilt/WheelRotation/BeamAngle/Zoom angles, degrees
  speed?: [number, number]; // rev/s signed or Hz for strobes
  brightness?: [number, number]; // Intensity 0..1
  percent?: [number, number]; // Focus/Iris/Frost/Fog/Zoom(percent form)/EffectSpeed...
  slot?: [number, number]; // WheelSlot / WheelShake slotNumber (1-based, may be fractional)
  wheel?: string; // wheel name (resolved: capability.wheel ?? channel name)
  color?: string; // ColorIntensity color name: Red|Green|Blue|Cyan|Magenta|Yellow|Amber|White|Warm White|Cold White|UV|Lime|Indigo
  colors?: string[]; // ColorPreset / WheelSlot colours (hex)
  colorTemperature?: [number, number]; // K
  shutterEffect?: string; // Open|Closed|Strobe|Pulse|RampUp|RampDown|RampUpDown|Lightning|Spikes|Burst
  randomTiming?: boolean;
  effectName?: string;
  /** index among same-kind caps in this channel, used for Macro / Prism k-th selection (1-based) */
  ordinal?: number;
  comment?: string;
}

export interface ModeChannel {
  /** 0-based offset of the coarse channel inside the fixture footprint */
  offset: number;
  /** offsets of fine channels (16-bit, 24-bit), in order */
  fine: number[];
  name: string; // OFL channel key (e.g. "Pan", "Red 3")
  /** 0 = master head, 1..P = matrix pixel (in matrix pixel order) */
  element: number;
  /**
   * Set only when the channel drives a partial pixel GROUP (OFL pixelGroups): every element it
   * controls (sorted, `element` is the first). Encode reads `element`, decode writes all of them.
   */
  elements?: number[];
  /** default value in full resolution */
  defaultValue: number;
  /** highlight value in full resolution, if defined */
  highlightValue?: number;
  /** maximum value of the full resolution (255, 65535, ...) */
  maxValue: number;
  capabilities: Capability[];
}

export interface ProfileMode {
  name: string;
  shortName?: string;
  /** footprint in DMX channels (includes null / unused slots) */
  channelCount: number;
  channels: ModeChannel[];
  /** number of elements: 1 (master) + pixel count used by this mode */
  elementCount: number;
}

export interface FixturePhysical {
  /** metres [width X, height Y, depth Z] */
  dims: [number, number, number];
  weight?: number;
  power?: number; // W
  /** full beam angle range in degrees */
  beamAngle: [number, number];
  panRange: number; // degrees, total
  tiltRange: number; // degrees, total
  source: LightSource;
  /** relative light output multiplier used by the visualizer (1 = typical 100W LED spot) */
  output: number;
}

export interface MatrixInfo {
  pixelCount: [number, number, number];
  /** pixel keys in element order (element k = pixelKeys[k-1]) */
  pixelKeys: string[];
  /** normalized pixel centre positions inside the fixture box, each -0.5..0.5 per axis */
  positions: [number, number, number][];
}

export interface FixtureProfile {
  /** "ofl:<manufacturer-key>/<fixture-key>" or "neveal:<key>" */
  id: string;
  manufacturer: string;
  name: string;
  shortName?: string;
  categories: string[];
  kind: VisualKind;
  physical: FixturePhysical;
  wheels: Record<string, Wheel>;
  modes: ProfileMode[];
  matrix?: MatrixInfo;
  /** has pan & tilt channels in at least one mode */
  movable: boolean;
}

/** Entry of the bundled library index (public/library/index.json). */
export interface LibraryEntry {
  id: string; // ofl:<man>/<key>
  manufacturer: string; // display name
  manKey: string;
  key: string;
  name: string;
  categories: string[];
  modes: { name: string; channels: number }[];
  /** relative URL of the raw OFL json under /library/ */
  path: string;
}
