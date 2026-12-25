/**
 * AUTO: moves the manual controls with the music, like an operator with a hand on every fader. The values of the user
 * are the centre and the music pulls away from them; a control that the user takes stays where it is put.
 */
import { CLEAR } from "./scene.ts";
import { KNOBS, type AutoParams, type Knob } from "./types.ts";

/** what it listens to; every signal goes 0..1 */
export interface Heard { energy: number; tension: number; robotic: number; rhythmic: number; melodic: number; vocal: number; aggressive: number; calm: number }
type Pull = Partial<Record<keyof Heard, number>>;

/** how far each signal takes each control when it goes from its middle to one end */
const PULL: Record<Knob, Pull> = {
  intensity: { energy: 0.3, aggressive: 0.12, calm: -0.15 },
  brightness: { energy: 0.12, calm: -0.1 },
  darkness: { energy: -0.12, robotic: 0.12, calm: 0.15, vocal: -0.06 },
  speed: { energy: 0.22, rhythmic: 0.1, calm: -0.22 },
  sync: { rhythmic: 0.15, robotic: 0.1, calm: -0.2 },
  inhuman: { robotic: 0.28, melodic: -0.08, vocal: -0.12 },
  repeat: { robotic: 0.1, vocal: 0.06, energy: -0.1 },
  focus: { energy: 0.18, vocal: -0.25 },
  symmetry: { robotic: 0.1, melodic: 0.08, aggressive: -0.12 },
  ambient: { vocal: 0.06, energy: 0.05, calm: 0.03, tension: -0.06 },
  few: { calm: 0.18, energy: -0.1, tension: 0.08 },
  melt: { calm: 0.25, melodic: 0.15, aggressive: -0.15 },
  riff: { rhythmic: 0.18, melodic: 0.06, calm: -0.08 },
  colorVar: { melodic: 0.15, energy: 0.12, robotic: -0.12 },
  colorRate: { energy: 0.2, rhythmic: 0.06, calm: -0.15 },
  contrast: { aggressive: 0.14, rhythmic: 0.1, calm: -0.2 },
  strobe: { energy: 0.15, aggressive: 0.22, tension: 0.12, vocal: -0.15, calm: -0.2 },
  blinder: { energy: 0.2, aggressive: 0.1, calm: -0.2 },
  haze: { calm: 0.08, tension: 0.1, energy: 0.05 },
};
const SIGNALS = ["energy", "tension", "robotic", "rhythmic", "melodic", "vocal", "aggressive", "calm"] as const;

export class Pilot {
  private readonly mean: Heard = { energy: 0.5, tension: 0.5, robotic: 0.5, rhythmic: 0.5, melodic: 0.5, vocal: 0.5, aggressive: 0.5, calm: 0.5 };
  /** what is added to each control now */
  private readonly off = {} as Record<Knob, number>;
  constructor() { this.reset(); }

  reset(): void {
    for (const k of KNOBS) this.off[k] = 0;
    for (const s of SIGNALS) this.mean[s] = 0.5;
  }

  /** the music, listened to with patience: a fader must not tremble with every hit */
  hear(dt: number, h: Heard): void {
    for (const s of SIGNALS) this.mean[s] += (h[s] - this.mean[s]) * Math.min(1, dt / (s === "energy" || s === "calm" || s === "tension" ? 2.5 : 7));
    for (const k of KNOBS) {
      let want = 0;
      for (const s of SIGNALS) want += (PULL[k][s] ?? 0) * (this.mean[s] - 0.5) * 2;
      this.off[k] += (want - this.off[k]) * Math.min(1, dt / 1.2);
    }
  }

  /** the controls that rule now */
  apply(p: AutoParams): AutoParams {
    if (!p.auto) return p;
    const out = { ...p };
    for (const k of KNOBS) {
      // what is off stays off (no strobe means no strobe), and so does what the user has taken
      if (p.mine.includes(k) || p[k] < 0.005) continue;
      out[k] = Math.max(0.02, Math.min(1, p[k] + this.off[k]));
      // above it everything is let loose and the designed looks are closed: only the user goes there
      if (k === "inhuman" && p.inhuman <= CLEAR) out.inhuman = Math.min(CLEAR, out.inhuman);
    }
    return out;
  }
}
