/**
 * Cue list playback runtime (tracking).
 *
 * A cue's target state is the merge of cues[0..k] (later values win, `releases` remove tracked
 * values and effects). Chase lists do not track: every step is its own state.
 * A GO builds a transition: for every index held now or in the target, `from` = the playback's
 * current value (new LTP values start from the current merged output, new HTP values from 0) and
 * `to` = target value (released values fade to 0 / their default and are then dropped).
 * Discrete attributes (gobo, prism...) snap at 50 % of the fade.
 *
 * Per tick work is allocation free; GO / BACK / GOTO allocate the new transition arrays.
 */
import { DISCRETE_MASK, HTP_MASK, L_STRIDE } from "../core/attributes.ts";
import type { PatchLayout } from "../core/layout.ts";
import type { Cue, CueList, EffectInstance, Fixture } from "../show/types.ts";
import type { PlaybackStatus } from "./protocol.ts";
import { RunningEffect, buildTargets } from "./effects.ts";

export interface CompiledCue {
  cue: Cue;
  /** tracked state after this cue, sorted by index */
  idx: Int32Array;
  val: Float32Array;
  /** tracked effects active in this cue */
  effects: EffectInstance[];
}

/** Compile the tracked states of a cue list for the current layout. */
export function compileCues(cl: CueList, layout: PatchLayout): CompiledCue[] {
  const track = cl.mode !== "chase";
  let state = new Map<number, number>();
  let fx = new Map<string, EffectInstance>();
  const out: CompiledCue[] = [];
  for (const cue of cl.cues) {
    if (!track) {
      state = new Map();
      fx = new Map();
    }
    if (cue.releases) {
      for (const fid in cue.releases) {
        const lf = layout.byId.get(fid);
        const attrs = cue.releases[fid];
        if (lf) {
          for (let e = 0; e < lf.elementCount; e++) {
            const b = (lf.elementBase + e) * L_STRIDE;
            if (!attrs.length) for (let a = 0; a < L_STRIDE; a++) state.delete(b + a);
            else for (const a of attrs) state.delete(b + a);
          }
        }
        // released attributes also stop tracked effects driving them on that fixture
        for (const [id, inst] of fx) {
          if (!inst.fixtureIds.includes(fid)) continue;
          if (!attrs.length || inst.layers.some((l) => attrs.includes(l.attr))) fx.delete(id);
        }
      }
    }
    for (const fid in cue.values) {
      const lf = layout.byId.get(fid);
      if (!lf) continue;
      const els = cue.values[fid];
      for (const ek in els) {
        const e = Number(ek);
        if (!(e >= 0 && e < lf.elementCount)) continue;
        const vals = els[ek];
        const b = (lf.elementBase + e) * L_STRIDE;
        for (const ak in vals) {
          const a = Number(ak);
          const v = vals[ak];
          if (a >= 0 && a < L_STRIDE && Number.isFinite(v)) state.set(b + a, v);
        }
      }
    }
    for (const e of cue.effects ?? []) fx.set(e.id, e);
    const keys = Int32Array.from(state.keys()).sort();
    const val = new Float32Array(keys.length);
    for (let i = 0; i < keys.length; i++) val[i] = state.get(keys[i])!;
    out.push({ cue, idx: keys, val, effects: [...fx.values()] });
  }
  return out;
}

const EMPTY_I = new Int32Array(0);
const EMPTY_F = new Float32Array(0);
const EMPTY_U = new Uint8Array(0);

/** Engine services a playback needs. */
export interface PlaybackHost {
  /** current merged logical output (previous tick) */
  readonly out: Float32Array;
  /** per index default value */
  readonly defaults: Float32Array;
  readonly layout: PatchLayout;
  readonly fixtures: Fixture[];
  bpm: number;
  nextOrder(): number;
}

export class Playback {
  cl: CueList;
  cues: CompiledCue[] = [];
  active = false;
  cueIndex = -1;
  level = 1;
  flash = false;
  private flashActivated = false;
  paused = false;
  private pauseAt = 0;
  /** activation order (LTP: higher wins) */
  order = 0;
  /** chase speed multiplier (speed fader) */
  speedMul = 1;
  faderFn: "master" | "xfade" | "speed" | "none" = "master";

  // transition
  private tIdx: Int32Array = EMPTY_I;
  private tAttr: Uint8Array = EMPTY_U;
  private tFrom: Float32Array = EMPTY_F;
  private tTo: Float32Array = EMPTY_F;
  /** bit 1 = releasing (drop when complete) */
  private tFlags: Uint8Array = EMPTY_U;
  private tStart = 0;
  private tFade = 0;
  private tDelay = 0;

  private offStart = -1;
  private chaseStepStart = 0;
  effects: RunningEffect[] = [];
  readonly status: PlaybackStatus;

  constructor(cl: CueList) {
    this.cl = cl;
    this.status = { cuelistId: cl.id, active: false, cueIndex: -1, progress: 1, level: 1, flash: false, paused: false };
  }

  /** (re)compile for a new cue list document and/or layout; keeps the running state */
  setList(cl: CueList, host: PlaybackHost, now: number): void {
    this.cl = cl;
    this.cues = compileCues(cl, host.layout);
    if (this.cueIndex >= this.cues.length) this.cueIndex = this.cues.length - 1;
    if (this.active && this.cueIndex >= 0) {
      // re-target silently to the recompiled state (snap)
      this.transition(this.cueIndex, 0, 0, now, host, true);
    } else if (!this.cues.length) this.deactivate();
  }

  // ----------------------------------------------------------------------------------------------
  // commands
  // ----------------------------------------------------------------------------------------------

  go(now: number, host: PlaybackHost): void {
    if (!this.cues.length) return;
    if (this.paused) {
      this.resume(now);
      return;
    }
    if (!this.active || this.cueIndex < 0) {
      this.goto(0, now, host);
      return;
    }
    let k = this.cueIndex + 1;
    if (k >= this.cues.length) {
      if (this.cl.loop || this.cl.mode === "chase") k = 0;
      else return;
    }
    this.goto(k, now, host);
  }

  back(now: number, host: PlaybackHost): void {
    if (!this.active || !this.cues.length) return;
    let k = this.cueIndex - 1;
    if (k < 0) {
      if (this.cl.loop || this.cl.mode === "chase") k = this.cues.length - 1;
      else return;
    }
    this.goto(k, now, host);
  }

  goto(k: number, now: number, host: PlaybackHost, fade?: number): void {
    if (!this.cues.length) return;
    k = Math.max(0, Math.min(this.cues.length - 1, Math.floor(k)));
    const cue = this.cues[k].cue;
    let f = fade ?? cue.fade;
    let d = fade !== undefined ? 0 : cue.delay;
    if (this.cl.mode === "chase") {
      f = this.cl.chase.fade * this.stepDuration(host);
      d = 0;
      this.chaseStepStart = now;
    }
    this.transition(k, f, d, now, host, false);
  }

  off(now: number): void {
    if (!this.active) return;
    if (this.cl.offFade > 0) {
      if (this.offStart < 0) this.offStart = now;
    } else this.deactivate();
  }

  setFlash(down: boolean, now: number, host: PlaybackHost): void {
    this.flash = down;
    if (down) {
      if (!this.active && this.cues.length) {
        this.flashActivated = true;
        this.transition(0, 0, 0, now, host, false);
      }
      this.offStart = -1;
    } else if (this.flashActivated) {
      this.flashActivated = false;
      this.deactivate();
    }
  }

  togglePause(now: number): void {
    if (!this.active) return;
    if (this.paused) this.resume(now);
    else {
      this.paused = true;
      this.pauseAt = now;
    }
  }

  private resume(now: number): void {
    const d = now - this.pauseAt;
    this.tStart += d;
    this.chaseStepStart += d;
    this.paused = false;
  }

  setLevel(level: number, now: number, host: PlaybackHost): void {
    const l = Math.max(0, Math.min(1, level));
    if (this.faderFn === "speed") {
      this.speedMul = l * 2;
      return;
    }
    if (this.faderFn === "none") return;
    const was = this.level;
    this.level = l;
    // fader start: raising the fader of an idle list starts it
    if (l > 0 && was <= 0 && !this.active && this.cues.length) this.goto(0, now, host, 0);
  }

  deactivate(): void {
    this.active = false;
    this.cueIndex = -1;
    this.paused = false;
    this.offStart = -1;
    this.flashActivated = false;
    this.tIdx = EMPTY_I;
    this.tAttr = EMPTY_U;
    this.tFrom = EMPTY_F;
    this.tTo = EMPTY_F;
    this.tFlags = EMPTY_U;
    this.effects.length = 0;
  }

  // ----------------------------------------------------------------------------------------------
  // transitions
  // ----------------------------------------------------------------------------------------------

  private stepDuration(host: PlaybackHost): number {
    const ch = this.cl.chase;
    if (ch.bpmSync) return ((ch.beats > 0 ? ch.beats : 1) * 60) / (host.bpm > 0 ? host.bpm : 120) / (this.speedMul > 0 ? this.speedMul : 1e-3);
    const rate = (ch.rate > 0 ? ch.rate : 1) * this.speedMul;
    return rate > 0 ? 1 / rate : 1e9;
  }

  progress(now: number): number {
    if (this.paused) now = this.pauseAt;
    const t = now - this.tStart - this.tDelay;
    if (t <= 0) return this.tFade <= 0 && this.tDelay <= 0 ? 1 : 0;
    return this.tFade > 0 ? Math.min(1, t / this.tFade) : 1;
  }

  private valueAt(j: number, p: number): number {
    const a = this.tAttr[j];
    if (DISCRETE_MASK[a]) return p < 0.5 ? this.tFrom[j] : this.tTo[j];
    return this.tFrom[j] + (this.tTo[j] - this.tFrom[j]) * p;
  }

  private transition(k: number, fade: number, delay: number, now: number, host: PlaybackHost, snap: boolean): void {
    const target = this.cues[k];
    const p = this.active ? this.progress(now) : 1;
    // merge current entries (still meaningful) with the target, both sorted by index
    const ci = this.tIdx;
    const n1 = ci.length;
    const n2 = target.idx.length;
    const idx: number[] = [];
    const from: number[] = [];
    const to: number[] = [];
    const flags: number[] = [];
    let i = 0, j = 0;
    const out = host.out;
    const defs = host.defaults;
    while (i < n1 || j < n2) {
      const a = i < n1 ? ci[i] : 0x7fffffff;
      const b = j < n2 ? target.idx[j] : 0x7fffffff;
      const key = a < b ? a : b;
      const attr = key % L_STRIDE;
      const htp = HTP_MASK[attr] === 1;
      let cur: number;
      let held = false;
      if (a === key) {
        const releasingDone = (this.tFlags[i] & 2) !== 0 && p >= 1;
        if (!releasingDone && this.active) {
          cur = this.valueAt(i, p);
          held = true;
        } else cur = htp ? 0 : out[key];
        i++;
      } else cur = htp ? 0 : out[key];
      if (b === key) {
        idx.push(key);
        from.push(snap ? target.val[j] : cur);
        to.push(target.val[j]);
        flags.push(0);
        j++;
      } else if (held) {
        // value no longer in the target: fade out then drop
        idx.push(key);
        from.push(cur);
        to.push(htp ? 0 : defs[key]);
        flags.push(2);
      }
    }
    this.tIdx = Int32Array.from(idx);
    this.tAttr = Uint8Array.from(idx, (x) => x % L_STRIDE);
    this.tFrom = Float32Array.from(from);
    this.tTo = Float32Array.from(to);
    this.tFlags = Uint8Array.from(flags);
    this.tStart = now;
    this.tFade = snap ? 0 : Math.max(0, fade);
    this.tDelay = snap ? 0 : Math.max(0, delay);
    if (!this.active) {
      this.active = true;
      this.order = host.nextOrder();
      this.chaseStepStart = now;
    }
    this.offStart = -1;
    this.paused = false;
    this.cueIndex = k;
    this.syncEffects(target.effects, now, host);
  }

  private syncEffects(list: EffectInstance[], now: number, host: PlaybackHost): void {
    for (const r of this.effects) if (!list.some((e) => e.id === r.inst.id)) r.stop(now);
    for (const e of list) {
      const r = this.effects.find((x) => x.inst.id === e.id && x.stopT < 0);
      const targets = buildTargets(e, host.layout, host.fixtures);
      if (r) r.update(e, targets);
      else this.effects.push(new RunningEffect(e, targets, now));
    }
  }

  /** rebuild effect targets after a re-patch */
  retarget(host: PlaybackHost): void {
    for (const r of this.effects) r.update(r.inst, buildTargets(r.inst, host.layout, host.fixtures));
  }

  // ----------------------------------------------------------------------------------------------
  // per tick
  // ----------------------------------------------------------------------------------------------

  /** automatic triggers: chase steps, follow / wait cues, off fade completion */
  update(now: number, host: PlaybackHost): void {
    if (!this.active) return;
    if (this.offStart >= 0 && this.offEnvelope(now) <= 0) {
      this.deactivate();
      return;
    }
    for (let i = this.effects.length - 1; i >= 0; i--) if (this.effects[i].finished(now)) this.effects.splice(i, 1);
    if (this.paused || this.offStart >= 0) return;
    if (this.cl.mode === "chase") {
      if (this.cues.length < 2) return;
      const dur = this.stepDuration(host);
      if (now - this.chaseStepStart >= dur) {
        const lag = now - this.chaseStepStart - dur;
        const next = (this.cueIndex + 1) % this.cues.length;
        const start = lag > dur ? now : this.chaseStepStart + dur;
        this.goto(next, now, host);
        this.chaseStepStart = start;
      }
      return;
    }
    const k = this.cueIndex + 1;
    let nk = k;
    if (nk >= this.cues.length) {
      if (!this.cl.loop) return;
      nk = 0;
    }
    if (nk === this.cueIndex) return;
    const next = this.cues[nk].cue;
    if (next.trigger === "follow") {
      if (now >= this.tStart + this.tDelay + this.tFade + Math.max(0, next.followTime || 0)) this.goto(nk, now, host);
    } else if (next.trigger === "wait") {
      if (now >= this.tStart + Math.max(0, next.followTime || 0)) this.goto(nk, now, host);
    }
  }

  private offEnvelope(now: number): number {
    if (this.offStart < 0) return 1;
    return this.cl.offFade > 0 ? 1 - (now - this.offStart) / this.cl.offFade : 0;
  }

  /** effective level for intensity (HTP) contributions */
  htpLevel(now: number): number {
    const l = this.flash ? 1 : this.faderFn === "master" ? this.level : 1;
    const e = this.offEnvelope(now);
    return l * (e > 0 ? e : 0);
  }

  /** LTP values apply while the fader is up (or flashing) */
  ltpOn(): boolean {
    return this.flash || this.faderFn !== "master" || this.level > 0;
  }

  /** merge this playback's values into out (HTP via stamp/tick, LTP overwrite) */
  applyValues(out: Float32Array, stamp: Uint32Array, tick: number, now: number): void {
    if (!this.active) return;
    const p = this.progress(now);
    const L = this.htpLevel(now);
    const ltp = this.ltpOn();
    const n = this.tIdx.length;
    for (let j = 0; j < n; j++) {
      if ((this.tFlags[j] & 2) !== 0 && p >= 1) continue;
      const i = this.tIdx[j];
      const a = this.tAttr[j];
      let v = this.valueAt(j, p);
      if (HTP_MASK[a] === 1) {
        v *= L;
        if (stamp[i] !== tick) {
          out[i] = v;
          stamp[i] = tick;
        } else if (v > out[i]) out[i] = v;
      } else if (ltp) out[i] = v;
    }
  }

  applyEffects(out: Float32Array, now: number, dt: number, beatPos: number, fxSpeed: number): void {
    if (!this.active || !this.effects.length) return;
    const level = this.ltpOn() ? this.htpLevel(now) : 0;
    for (let i = 0; i < this.effects.length; i++) this.effects[i].apply(out, now, dt, beatPos, fxSpeed, level);
  }

  updateStatus(now: number): void {
    const s = this.status;
    s.active = this.active;
    s.cueIndex = this.cueIndex;
    s.progress = this.active ? this.progress(now) : 1;
    s.level = this.faderFn === "speed" ? this.speedMul / 2 : this.level;
    s.flash = this.flash;
    s.paused = this.paused;
  }
}
