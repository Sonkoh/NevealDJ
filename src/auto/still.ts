/**
 * Pause: the lights stay as they are, steady, until the operator lets them go. The heads slow down to a stop, nothing
 * blinks and whatever would be unpleasant when it does not move (lasers, strobes, blinders) goes dark.
 */
import { A, L_STRIDE } from "../core/attributes.ts";
import type { Rig } from "./rig.ts";

const IN = 0.8, OUT = 1.2;
/** level of the brightest light of the picture */
const LEVEL = 0.6;
const DARK = ["lasers", "strobes", "blinders"];
const TURNING = [A.PrismRot, A.GoboRot, A.GoboShake, A.ColorSpin, A.FxRot, A.MacroSpeed];

export class Still {
  held = false;
  private mix = 0;
  private photo = new Float32Array(0);
  /** level of each emitter lately: a picture taken between two flashes must not be black */
  private mean = new Float32Array(0);
  private want = false;

  /** 0 = the show plays .. 1 = everything is still */
  get amount(): number {
    return this.mix * this.mix * (3 - 2 * this.mix);
  }

  hold(on: boolean): void {
    if (on && !this.held) this.want = true;
    this.held = on;
  }
  /** back to the show at once */
  drop(): void {
    this.held = this.want = false;
    this.mix = 0;
  }

  /** after the show has drawn itself in `out`; `gain` = brightness of the show, `fade` = its fade in and out */
  apply(out: Float32Array, rig: Rig, dt: number, gain: number, fade: number): void {
    if (this.photo.length !== out.length || this.mean.length !== rig.count) {
      this.photo = new Float32Array(out.length);
      this.mean = new Float32Array(rig.count);
      this.want = this.held;
    }
    const { photo, mean } = this;
    if (this.want) { this.want = false; this.take(out, rig, gain); }
    this.mix = Math.max(0, Math.min(1, this.mix + (this.held ? dt / IN : -dt / OUT)));
    if (this.mix <= 0 && !this.held) {
      const k = Math.min(1, dt / 2);
      for (let i = 0; i < rig.count; i++) mean[i] += (out[rig.elem[i] * L_STRIDE + A.Dimmer] - mean[i]) * k;
      return;
    }
    const w = this.amount;
    for (const f of rig.fixtures) {
      if (f.role === "smoke") {
        // the haze stays; a burst of smoke does not
        if (!f.hazer) out[f.base * L_STRIDE + A.Fog] = 0;
        continue;
      }
      const dark = DARK.includes(f.role);
      for (let e = f.base; e < f.base + f.count; e++) {
        const o = e * L_STRIDE;
        if (dark) { out[o + A.Dimmer] = 0; continue; }
        out[o + A.Dimmer] += (photo[o + A.Dimmer] * fade - out[o + A.Dimmer]) * w;
        for (const a of [A.ColorR, A.ColorG, A.ColorB, A.Zoom]) out[o + a] += (photo[o + a] - out[o + a]) * w;
        // what jumps from one value to another changes when it is least seen
        if (this.held || w > 0.5) for (const a of [A.Gobo, A.Prism, A.Macro]) out[o + a] = photo[o + a];
        for (const a of TURNING) out[o + a] *= 1 - w;
        out[o + A.Strobe] = 0;
      }
    }
  }

  private take(out: Float32Array, rig: Rig, gain: number): void {
    const { photo, mean } = this;
    photo.set(out);
    let top = 0;
    const part = (i: number): boolean => { const r = rig.fixtures[rig.owner[i]].role; return r !== "smoke" && !DARK.includes(r); };
    for (let i = 0; i < rig.count; i++) if (part(i)) top = Math.max(top, mean[i]);
    for (let i = 0; i < rig.count; i++) {
      if (!part(i)) continue;
      const o = rig.elem[i] * L_STRIDE;
      // nothing was on: a soft, even light
      photo[o + A.Dimmer] = LEVEL * gain * (top > 0.01 ? Math.sqrt(mean[i] / top) : 0.6);
      if (photo[o + A.ColorR] + photo[o + A.ColorG] + photo[o + A.ColorB] < 0.05) photo[o + A.ColorR] = photo[o + A.ColorG] = photo[o + A.ColorB] = 1;
    }
  }
}
