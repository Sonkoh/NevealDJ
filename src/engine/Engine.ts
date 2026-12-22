/**
 * Neveal engine: pure class (no worker APIs) that owns the patch, programmer, playbacks, effects,
 * grand master and the DMX codecs. All control goes through `handle(msg: ToEngine)` so the UI, tests
 * and a future show sequencer drive it identically. `tick(now)` produces one frame:
 *
 *   defaults -> playbacks (HTP intensity scaled by fader, LTP by activation order)
 *            -> playback effects -> programmer values (with fade) -> programmer effects
 *            -> highlight -> pixel map -> grand master / blackout (element 0 intensity)
 *            -> ENCODE logical -> DMX universes -> DECODE DMX -> visual state
 *
 * The visual state is decoded from the DMX the engine just produced, so the visualizer shows exactly
 * what the DMX means for the real fixture. Per tick work uses preallocated typed arrays only.
 */
import { A, ATTR_DEFAULTS, DISCRETE_MASK, L_STRIDE, V_STRIDE } from "../core/attributes.ts";
import { compileCodec } from "../core/codec/index.ts";
import type { FixtureCodec } from "../core/codec/index.ts";
import { buildLayout } from "../core/layout.ts";
import type { PatchLayout } from "../core/layout.ts";
import { parseCached } from "../core/profile/library.ts";
import type { FixtureProfile } from "../core/profile/types.ts";
import type { CueList, EffectInstance, Executor, Fixture, FixtureValues } from "../show/types.ts";
import type { PlaybackStatus, ToEngine } from "./protocol.ts";
import { RunningEffect, buildTargets } from "./effects.ts";
import { Playback } from "./playback.ts";
import type { PlaybackHost } from "./playback.ts";
import { roleOf } from "../auto/rig.ts";

const WHITE = [A.Dimmer, A.ColorR, A.ColorG, A.ColorB];
const CLEAR = [A.ColorWheel, A.ColorSpin, A.CTC, A.UV, A.Strobe, A.Gobo, A.Gobo2, A.Prism, A.Macro];

/** One tick result. Arrays are the engine's own buffers: copy them before the next tick. */
export interface EngineFrameData {
  time: number;
  beat: number;
  beatPhase: number;
  elementCount: number;
  /** merged logical output, elementCount * L_STRIDE */
  logical: Float32Array;
  /** decoded visual state, elementCount * V_STRIDE */
  visual: Float32Array;
  /** universes.length * 512 bytes in the order of `universes` */
  dmx: Uint8Array;
  universes: number[];
  playbacks: PlaybackStatus[];
  /** tick cost in ms */
  cost: number;
}

const EMPTY_LAYOUT: PatchLayout = { fixtures: [], byId: new Map(), elementCount: 0, elementFixture: new Int32Array(0), universes: [] };

const now01 = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** a generator of light that plays under cues and programmer */
export interface BaseLayer {
  readonly active: boolean;
  patch(layout: PatchLayout, fixtures: Fixture[]): void;
  render(out: Float32Array, now: number, dt: number): void;
}

export class Engine implements PlaybackHost {
  /** error sink (worker posts them to the main thread) */
  onError: ((message: string) => void) | null = null;

  // ---- patch
  layout: PatchLayout = EMPTY_LAYOUT;
  fixtures: Fixture[] = [];
  private profiles = new Map<string, FixtureProfile>();
  private codecs: FixtureCodec[] = [];
  private dmxOffsets = new Int32Array(0);
  private el0List = new Int32Array(0);
  /** element -> number of elements of its fixture when the element is element 0, else 0 */
  private el0Count = new Int32Array(0);

  // ---- state buffers
  out = new Float32Array(0);
  defaults = new Float32Array(0);
  private stamp = new Uint32Array(0);
  private visual = new Float32Array(0);
  private dmxAll = new Uint8Array(0);
  private dmxView = new Uint8Array(0);
  private tickId = 0;

  // ---- programmer
  private progVal = new Float32Array(0);
  private progMask = new Uint8Array(0);
  private progFrom = new Float32Array(0);
  private progStart = new Float64Array(0);
  private progDur = new Float32Array(0);
  private progFade = 0;
  private progCount = 0;
  private progFx: RunningEffect[] = [];

  // ---- playbacks
  private cuelists: CueList[] = [];
  private executors: Executor[] = [];
  private pbs: Playback[] = [];
  private pbById = new Map<string, Playback>();
  /** playbacks sorted by activation order */
  private pbOrder: Playback[] = [];
  private orderCounter = 0;
  private statuses: PlaybackStatus[] = [];

  // ---- masters, tempo
  private grand = 1;
  private blackout = false;
  private white = false;
  /** 0..1: the white comes and goes with a short fade, it never flashes */
  private whiteMix = 0;
  /** elements that light the room, and the ones that go dark meanwhile (lasers and strobes) */
  private whiteOn: Int32Array = new Int32Array(0);
  private whiteOff: Int32Array = new Int32Array(0);
  private fxSpeed = 1;
  bpm = 120;
  /** optional generator drawn right after the defaults (see src/auto) */
  base: BaseLayer | null = null;
  private beatOrigin = 0;
  private beatT0 = 0;

  // ---- overlays
  private highlight: Int32Array = new Int32Array(0);
  private pmElems: Int32Array = new Int32Array(0);
  private pmRgb: Float32Array = new Float32Array(0);
  private pmAmount = 0;

  // ---- clock
  private time = 0;
  private lastTick = -1;
  private readonly frame: EngineFrameData;

  constructor() {
    this.frame = {
      time: 0,
      beat: 0,
      beatPhase: 0,
      elementCount: 0,
      logical: this.out,
      visual: this.visual,
      dmx: this.dmxView,
      universes: [],
      playbacks: this.statuses,
      cost: 0,
    };
  }

  nextOrder(): number {
    return ++this.orderCounter;
  }

  get elementCount(): number {
    return this.layout.elementCount;
  }

  get now(): number {
    return this.time;
  }

  private error(message: string): void {
    if (this.onError) this.onError(message);
  }

  // ==============================================================================================
  // messages
  // ==============================================================================================

  handle(msg: ToEngine): void {
    try {
      this.dispatch(msg);
    } catch (e) {
      this.error(`${msg.t}: ${(e as Error).message ?? String(e)}`);
    }
  }

  private dispatch(msg: ToEngine): void {
    const now = this.time;
    switch (msg.t) {
      case "patch":
        this.patch(msg.fixtures, msg.profiles);
        break;
      case "cuelists":
        this.setCuelists(msg.cuelists, msg.executors);
        break;
      case "prog.set": {
        const n = Math.min(msg.elems.length, msg.values.length);
        const a = msg.attr | 0;
        if (a < 0 || a >= L_STRIDE) return;
        for (let i = 0; i < n; i++) {
          const e = msg.elems[i];
          if (e >= 0 && e < this.elementCount) this.progSet(e * L_STRIDE + a, msg.values[i], now);
        }
        break;
      }
      case "prog.setMany":
        this.progSetMany(msg.values, now);
        break;
      case "prog.release": {
        for (let i = 0; i < msg.elems.length; i++) {
          const e = msg.elems[i];
          if (!(e >= 0 && e < this.elementCount)) continue;
          if (!msg.attrs.length) for (let a = 0; a < L_STRIDE; a++) this.progRelease(e * L_STRIDE + a);
          else for (const a of msg.attrs) if (a >= 0 && a < L_STRIDE) this.progRelease(e * L_STRIDE + a);
        }
        break;
      }
      case "prog.clear":
        this.progMask.fill(0);
        this.progDur.fill(0);
        this.progCount = 0;
        break;
      case "prog.effects":
        this.setProgEffects(msg.effects, now);
        break;
      case "prog.fade":
        this.progFade = Math.max(0, msg.seconds || 0);
        break;
      case "pb.go":
        this.pbById.get(msg.cuelistId)?.go(now, this);
        this.sortPlaybacks();
        break;
      case "pb.back":
        this.pbById.get(msg.cuelistId)?.back(now, this);
        break;
      case "pb.goto":
        this.pbById.get(msg.cuelistId)?.goto(msg.cueIndex, now, this, msg.fade);
        this.sortPlaybacks();
        break;
      case "pb.off":
        this.pbById.get(msg.cuelistId)?.off(now);
        break;
      case "pb.flash":
        this.pbById.get(msg.cuelistId)?.setFlash(msg.down, now, this);
        this.sortPlaybacks();
        break;
      case "pb.pause":
        this.pbById.get(msg.cuelistId)?.togglePause(now);
        break;
      case "pb.fader":
        this.pbById.get(msg.cuelistId)?.setLevel(msg.level, now, this);
        this.sortPlaybacks();
        break;
      case "pb.offAll":
        for (const p of this.pbs) p.off(now);
        break;
      case "master":
        this.grand = Math.max(0, Math.min(1, msg.grand));
        this.blackout = !!msg.blackout;
        this.white = !!msg.white;
        if (msg.fxSpeed !== undefined && Number.isFinite(msg.fxSpeed)) this.fxSpeed = Math.max(0, msg.fxSpeed);
        break;
      case "tempo": {
        const pos = this.beatPos(now);
        if (msg.bpm > 0 && Number.isFinite(msg.bpm)) {
          this.beatOrigin = pos;
          this.beatT0 = now;
          this.bpm = Math.max(1, Math.min(999, msg.bpm));
        }
        // beatAt comes from another clock (main thread): we align a beat to "now"
        if (msg.beatAt !== undefined) {
          this.beatOrigin = Math.round(this.beatPos(now));
          this.beatT0 = now;
        }
        break;
      }
      case "highlight":
        this.highlight = this.expandMasters(msg.elems);
        break;
      case "pixelmap":
        this.pmElems = Int32Array.from(msg.elems);
        this.pmRgb = Float32Array.from(msg.rgb);
        this.pmAmount = Math.max(0, Math.min(1, msg.amount));
        break;
      case "rate":
      case "recycle":
        // handled by the worker wrapper
        break;
    }
  }

  // ==============================================================================================
  // patch
  // ==============================================================================================

  private patch(fixtures: Fixture[], rawProfiles: Record<string, unknown>): void {
    const profiles = new Map<string, FixtureProfile>();
    for (const id in rawProfiles) profiles.set(id, parseCached(id, rawProfiles[id]));
    const layout = buildLayout(fixtures, profiles);
    const codecs: FixtureCodec[] = [];
    for (const lf of layout.fixtures) codecs.push(compileCodec(lf, fixtures[lf.index]));

    const E = layout.elementCount;
    const N = E * L_STRIDE;
    const oldLayout = this.layout;
    const old = { val: this.progVal, mask: this.progMask };

    // DMX buffer: real universes first, then a scratch area for unpatched / out-of-range fixtures
    const uniIndex = new Map<number, number>();
    layout.universes.forEach((u, i) => uniIndex.set(u, i));
    const U = layout.universes.length;
    let scratch = U * 512;
    const offsets = new Int32Array(layout.fixtures.length);
    for (let i = 0; i < layout.fixtures.length; i++) {
      const lf = layout.fixtures[i];
      const fp = codecs[i].footprint;
      const ui = uniIndex.get(lf.universe);
      const start = lf.address - 1;
      if (ui !== undefined && start >= 0 && start + fp <= 512) offsets[i] = ui * 512 + start;
      else {
        offsets[i] = scratch;
        scratch += fp;
      }
    }

    this.profiles = profiles;
    this.layout = layout;
    this.fixtures = fixtures;
    this.codecs = codecs;
    this.dmxOffsets = offsets;
    this.dmxAll = new Uint8Array(scratch);
    this.dmxView = this.dmxAll.subarray(0, U * 512);
    this.out = new Float32Array(N);
    this.defaults = new Float32Array(N);
    this.stamp = new Uint32Array(N);
    this.visual = new Float32Array(E * V_STRIDE);
    this.el0List = Int32Array.from(layout.fixtures.map((lf) => lf.elementBase));
    this.el0Count = new Int32Array(E);
    for (const lf of layout.fixtures) {
      this.el0Count[lf.elementBase] = lf.elementCount;
      for (let e = 0; e < lf.elementCount; e++) {
        const b = (lf.elementBase + e) * L_STRIDE;
        this.defaults.set(ATTR_DEFAULTS, b);
        // pixels: full by default, element 0 (master) dims them
        if (e > 0) this.defaults[b + A.Dimmer] = 1;
      }
    }
    this.out.set(this.defaults);

    // programmer: keep values of fixtures that still exist
    this.progVal = new Float32Array(N);
    this.progMask = new Uint8Array(N);
    this.progFrom = new Float32Array(N);
    this.progStart = new Float64Array(N);
    this.progDur = new Float32Array(N);
    this.progCount = 0;
    for (const olf of oldLayout.fixtures) {
      const nlf = layout.byId.get(olf.id);
      if (!nlf) continue;
      const n = Math.min(olf.elementCount, nlf.elementCount) * L_STRIDE;
      const ob = olf.elementBase * L_STRIDE;
      const nb = nlf.elementBase * L_STRIDE;
      for (let k = 0; k < n; k++) {
        if (!old.mask[ob + k]) continue;
        this.progMask[nb + k] = 1;
        this.progVal[nb + k] = old.val[ob + k];
        this.progCount++;
      }
    }
    this.highlight = new Int32Array(0);
    const on: number[] = [], off: number[] = [];
    for (const lf of layout.fixtures) {
      const role = roleOf(lf.profile.kind);
      if (!role || role === "smoke" || role === "screens") continue;
      const to = role === "lasers" || role === "strobes" ? off : on;
      for (let k = 0; k < lf.elementCount; k++) to.push(lf.elementBase + k);
    }
    this.whiteOn = Int32Array.from(on);
    this.whiteOff = Int32Array.from(off);
    this.pmElems = new Int32Array(0);
    this.pmRgb = new Float32Array(0);

    // playbacks & effects re-targeted to the new element indices
    for (const p of this.pbs) {
      p.setList(p.cl, this, this.time);
      p.retarget(this);
    }
    for (const r of this.progFx) r.update(r.inst, buildTargets(r.inst, layout, fixtures));

    const f = this.frame;
    f.elementCount = E;
    f.logical = this.out;
    f.visual = this.visual;
    f.dmx = this.dmxView;
    f.universes = layout.universes;
    this.base?.patch(layout, fixtures);
  }

  /** follow an external clock (live music): beat position `beat` is now */
  followClock(bpm: number, beat: number): void {
    this.beatOrigin = beat;
    this.beatT0 = this.time;
    this.bpm = Math.max(1, Math.min(999, bpm));
  }

  /** parsed profile by id (current patch) */
  getProfile(id: string): FixtureProfile | undefined {
    return this.profiles.get(id);
  }

  private expandMasters(elems: Int32Array): Int32Array {
    const out: number[] = [];
    for (let i = 0; i < elems.length; i++) {
      const e = elems[i];
      if (!(e >= 0 && e < this.elementCount)) continue;
      const c = this.el0Count[e];
      if (c > 1) for (let k = 0; k < c; k++) out.push(e + k);
      else out.push(e);
    }
    return Int32Array.from(new Set(out));
  }

  // ==============================================================================================
  // cue lists
  // ==============================================================================================

  private setCuelists(cuelists: CueList[], executors: Executor[]): void {
    this.cuelists = cuelists;
    this.executors = executors;
    const next: Playback[] = [];
    const byId = new Map<string, Playback>();
    for (const cl of cuelists) {
      let p = this.pbById.get(cl.id);
      if (!p) p = new Playback(cl);
      const ex = executors.find((x) => x.cuelistId === cl.id);
      p.faderFn = ex ? ex.faderFn : "master";
      p.setList(cl, this, this.time);
      next.push(p);
      byId.set(cl.id, p);
    }
    this.pbs = next;
    this.pbById = byId;
    this.statuses.length = 0;
    for (const p of next) this.statuses.push(p.status);
    this.sortPlaybacks();
  }

  private sortPlaybacks(): void {
    this.pbOrder = this.pbs.slice().sort((a, b) => a.order - b.order || a.cl.priority - b.cl.priority);
  }

  // ==============================================================================================
  // programmer
  // ==============================================================================================

  private progSet(i: number, v: number, now: number): void {
    if (!Number.isFinite(v)) return;
    if (!this.progMask[i]) this.progCount++;
    if (this.progFade > 0) {
      this.progFrom[i] = this.out[i];
      this.progStart[i] = now;
      this.progDur[i] = this.progFade;
    } else this.progDur[i] = 0;
    this.progVal[i] = v;
    this.progMask[i] = 1;
  }

  private progRelease(i: number): void {
    if (this.progMask[i]) this.progCount--;
    this.progMask[i] = 0;
    this.progDur[i] = 0;
  }

  private progSetMany(values: FixtureValues, now: number): void {
    for (const fid in values) {
      const lf = this.layout.byId.get(fid);
      if (!lf) continue;
      const els = values[fid];
      for (const ek in els) {
        const e = Number(ek);
        if (!(e >= 0 && e < lf.elementCount)) continue;
        const vals = els[ek];
        const b = (lf.elementBase + e) * L_STRIDE;
        for (const ak in vals) {
          const a = Number(ak);
          if (a >= 0 && a < L_STRIDE) this.progSet(b + a, vals[ak], now);
        }
      }
    }
  }

  private setProgEffects(list: EffectInstance[], now: number): void {
    for (const r of this.progFx) if (!list.some((e) => e.id === r.inst.id)) r.stop(now);
    for (const e of list) {
      const targets = buildTargets(e, this.layout, this.fixtures);
      const r = this.progFx.find((x) => x.inst.id === e.id && x.stopT < 0);
      if (r) r.update(e, targets);
      else this.progFx.push(new RunningEffect(e, targets, now));
    }
  }

  // ==============================================================================================
  // tick
  // ==============================================================================================

  private beatPos(now: number): number {
    return this.beatOrigin + ((now - this.beatT0) * this.bpm) / 60;
  }

  tick(now: number): EngineFrameData {
    const t0 = now01();
    const dt = this.lastTick < 0 ? 0 : Math.max(0, Math.min(0.25, now - this.lastTick));
    this.lastTick = now;
    this.time = now;
    const beatPos = this.beatPos(now);
    const out = this.out;
    const N = out.length;
    const tick = (this.tickId = (this.tickId + 1) >>> 0 || 1);

    // 1. playback automation (follow / wait / chase / off completion)
    let resort = false;
    for (let i = 0; i < this.pbOrder.length; i++) {
      const p = this.pbOrder[i];
      const wasActive = p.active;
      p.update(now, this);
      if (p.active !== wasActive) resort = true;
    }
    if (resort) this.sortPlaybacks();

    // 2. defaults
    out.set(this.defaults);

    // 2b. base layer (Autoshow): below cues and programmer
    if (this.base?.active) this.base.render(out, now, dt);

    // 3. playback values (activation order: later LTP wins, HTP max)
    const order = this.pbOrder;
    for (let i = 0; i < order.length; i++) order[i].applyValues(out, this.stamp, tick, now);
    // 4. playback effects
    for (let i = 0; i < order.length; i++) order[i].applyEffects(out, now, dt, beatPos, this.fxSpeed);

    // 5. programmer values
    if (this.progCount > 0) {
      const mask = this.progMask;
      const val = this.progVal;
      const dur = this.progDur;
      for (let i = 0; i < N; i++) {
        if (!mask[i]) continue;
        const d = dur[i];
        if (d > 0) {
          const p = (now - this.progStart[i]) / d;
          if (p >= 1) {
            dur[i] = 0;
            out[i] = val[i];
          } else {
            const from = this.progFrom[i];
            out[i] = DISCRETE_MASK[i % L_STRIDE] ? (p < 0.5 ? from : val[i]) : from + (val[i] - from) * (p < 0 ? 0 : p);
          }
        } else out[i] = val[i];
      }
    }

    // 6. programmer effects
    const pf = this.progFx;
    for (let i = pf.length - 1; i >= 0; i--) if (pf[i].finished(now)) pf.splice(i, 1);
    for (let i = 0; i < pf.length; i++) pf[i].apply(out, now, dt, beatPos, this.fxSpeed, 1);

    // 7. highlight: full, white, open
    const hl = this.highlight;
    for (let i = 0; i < hl.length; i++) {
      const b = hl[i] * L_STRIDE;
      out[b + A.Dimmer] = 1;
      out[b + A.ColorR] = 1;
      out[b + A.ColorG] = 1;
      out[b + A.ColorB] = 1;
      out[b + A.ColorWheel] = 0;
      out[b + A.CTC] = 0;
      out[b + A.Shutter] = 1;
      out[b + A.Strobe] = 0;
      out[b + A.Iris] = 1;
      out[b + A.Gobo] = 0;
      out[b + A.Gobo2] = 0;
      out[b + A.Prism] = 0;
      out[b + A.Frost] = 0;
      out[b + A.Macro] = 0;
    }

    // 8. pixel map overlay
    const pm = this.pmElems;
    const amt = this.pmAmount;
    if (amt > 0) {
      const E = this.elementCount;
      for (let i = 0; i < pm.length; i++) {
        const e = pm[i];
        if (!(e >= 0 && e < E)) continue;
        const b = e * L_STRIDE;
        out[b + A.ColorR] += (this.pmRgb[i * 3] - out[b + A.ColorR]) * amt;
        out[b + A.ColorG] += (this.pmRgb[i * 3 + 1] - out[b + A.ColorG]) * amt;
        out[b + A.ColorB] += (this.pmRgb[i * 3 + 2] - out[b + A.ColorB]) * amt;
        out[b + A.ColorWheel] = 0;
      }
    }

    // 8b. white while it is held: over everything, under the grand master and the blackout. Heads keep their aim
    this.whiteMix = Math.max(0, Math.min(1, this.whiteMix + (this.white ? dt / 0.2 : -dt / 0.5)));
    if (this.whiteMix > 0) {
      const w = this.whiteMix * this.whiteMix * (3 - 2 * this.whiteMix);
      for (const e of this.whiteOn) {
        const b = e * L_STRIDE;
        for (const c of WHITE) out[b + c] += (1 - out[b + c]) * w;
        if (w < 0.3) continue;
        for (const c of CLEAR) out[b + c] = 0;
        out[b + A.Shutter] = out[b + A.Iris] = 1;
      }
      for (const e of this.whiteOff) out[e * L_STRIDE + A.Dimmer] *= 1 - w;
    }

    // 9. grand master & blackout on master intensity (pixels are scaled through element 0)
    const gm = this.blackout ? 0 : this.grand;
    if (gm < 1) {
      const l0 = this.el0List;
      for (let i = 0; i < l0.length; i++) out[l0[i] * L_STRIDE + A.Dimmer] *= gm;
    }

    // 10. encode -> DMX -> decode
    const codecs = this.codecs;
    const offs = this.dmxOffsets;
    const dmx = this.dmxAll;
    for (let i = 0; i < codecs.length; i++) codecs[i].encode(out, dmx, offs[i]);
    const vis = this.visual;
    for (let i = 0; i < codecs.length; i++) codecs[i].decode(dmx, offs[i], vis);

    // 11. status
    for (let i = 0; i < this.pbs.length; i++) this.pbs[i].updateStatus(now);
    const f = this.frame;
    f.time = now;
    f.beat = Math.floor(beatPos);
    f.beatPhase = beatPos - f.beat;
    f.cost = now01() - t0;
    return f;
  }
}
