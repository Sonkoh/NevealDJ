/**
 * Fixture models (procedural, instanced), per-frame physics and beam / laser / smoke emission.
 *
 * Local space conventions (fixture origin = centre of the base / mounting side, metres):
 *  - moving-head: profile dims (W,H,D) -> X,Y,Z; base at y=0..; home beam = +Y; dir = Ry(pan) Rx(tilt) (0,1,0)
 *  - every other light emitter (par, bars, matrix, strobe, blinder, flower, laser, dimmer, scanner, generic):
 *    the OFL front face (W x H) is the local +Y face, depth D along +Y, so the beam shoots along local +Y
 *    (rotate [90,0,0] to face +Z, [180,0,0] to point down from a truss). OFL pixel x -> +X, OFL pixel y -> -Z.
 *  - smoke / hazer / fan: natural box (W,H,D) standing on the floor, output towards local +Z.
 * Per-frame work only writes typed arrays (instances, beams, lasers), no allocation.
 */
import { V, V_STRIDE } from "../core/attributes.ts";
import type { PatchLayout } from "../core/layout.ts";
import type { FixtureProfile, VisualKind } from "../core/profile/types.ts";
import type { Show } from "../show/types.ts";
import type { World } from "./world.ts";
import type { BeamBuffer, LaserBuffer } from "./beams.ts";
import type { HazeSim } from "./haze.ts";
import { GOBO_FLOWER } from "./gobos.ts";
import { motorParams, motorStep, strobeShape } from "./kinematics.ts";
import { DEG, clamp, m34Mul, m34PanTilt, m34TRxS, m34TRyS, m34TRzS, m34TS } from "./math.ts";

export const K = {
  MH: 0, SCAN: 1, PAR: 2, WASHBAR: 3, PIXBAR: 4, MATRIX: 5, STROBE: 6, BLINDER: 7, FLOWER: 8, LASER: 9,
  SMOKE: 10, HAZER: 11, FAN: 12, DIMMER: 13, SCREEN: 14, GENERIC: 15,
} as const;

const KIND_CODE: Record<VisualKind, number> = {
  "moving-head": K.MH, scanner: K.SCAN, par: K.PAR, "wash-bar": K.WASHBAR, "pixel-bar": K.PIXBAR, matrix: K.MATRIX,
  strobe: K.STROBE, blinder: K.BLINDER, flower: K.FLOWER, laser: K.LASER, smoke: K.SMOKE, hazer: K.HAZER, fan: K.FAN,
  dimmer: K.DIMMER, screen: K.SCREEN, generic: K.GENERIC,
};

const DEFAULT_DIMS: number[][] = [
  [0.4, 0.6, 0.3], [0.3, 0.26, 0.72], [0.22, 0.26, 0.2], [1.0, 0.12, 0.12], [1.0, 0.09, 0.09], [0.5, 0.5, 0.11],
  [0.52, 0.23, 0.18], [0.52, 0.26, 0.2], [0.33, 0.26, 0.3], [0.26, 0.12, 0.3], [0.3, 0.25, 0.62], [0.4, 0.3, 0.6],
  [0.6, 0.6, 0.25], [0.26, 0.38, 0.28], [1, 1, 0.1], [0.3, 0.3, 0.3],
];
const DEFAULT_ANGLE = [15, 14, 25, 30, 20, 30, 90, 50, 8, 1, 0, 0, 0, 24, 120, 30];

/** global light calibration */
export const LIGHT_K = 1.0;
const LENS_E = 9;
const CELL_E = 5;
const PS = 16; // physics state stride
const BODY = [0.018, 0.019, 0.021];

const tA = new Float32Array(12);
const tB = new Float32Array(12);
const tH = new Float32Array(12);

export class FixtureSystem {
  n = 0;
  ids: string[] = [];
  kind = new Int8Array(0);
  owner = new Int32Array(0);
  elemBase = new Int32Array(0);
  elemCount = new Int32Array(0);
  /** local dims X,Y,Z after mapping */
  dims = new Float32Array(0);
  /** pivot Y (moving head / scanner mirror) or lens Y */
  pivot = new Float32Array(0);
  slot = new Int32Array(0); // 4 dynamic slots per fixture
  cellStart = new Int32Array(0);
  cellCount = new Int32Array(0);
  cellDisc = new Uint8Array(0);
  cellPos = new Float32Array(0); // local xyz per cell
  cellElem = new Int32Array(0); // element offset (0 = master) per cell
  angMin = new Float32Array(0);
  angMax = new Float32Array(0);
  output = new Float32Array(0);
  source = new Int8Array(0); // 0 led, 1 discharge, 2 halogen, 3 laser/none
  panRange = new Float32Array(0);
  tiltRange = new Float32Array(0);
  motor = new Float32Array(0);
  state = new Float32Array(0);
  elemInt = new Float32Array(0);
  /** latest beam origin (xyz) + dir (xyz) per fixture (POV camera) */
  beamOut = new Float32Array(0);
  flags = new Uint8Array(0); // 1 invertPan, 2 invertTilt, 4 swap
  /** screen object id -> global element index of its virtual screen fixture */
  screenElem = new Map<string, number>();
  primaryBeams = 0;
  cellBeams = 0;
  hasSmoke = false;
  private seed = 987654321;
  private time = 0;

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0;
    return ((this.seed >>> 0) & 0xffffff) / 0x1000000;
  }

  /** Build static + dynamic instances for every fixture. world.owners for fixtures are created here. */
  build(world: World, show: Show, layout: PatchLayout): void {
    const fx = layout.fixtures;
    const n = fx.length;
    this.n = n;
    const prevIds = this.ids;
    const oldBase = this.elemBase;
    this.ids = fx.map((f) => f.id);
    this.kind = new Int8Array(n);
    this.owner = new Int32Array(n);
    this.elemBase = new Int32Array(n);
    this.elemCount = new Int32Array(n);
    this.dims = new Float32Array(n * 3);
    this.pivot = new Float32Array(n);
    this.slot = new Int32Array(n * 4).fill(-1);
    this.cellStart = new Int32Array(n);
    this.cellCount = new Int32Array(n);
    this.cellDisc = new Uint8Array(n);
    this.angMin = new Float32Array(n);
    this.angMax = new Float32Array(n);
    this.output = new Float32Array(n);
    this.source = new Int8Array(n);
    this.panRange = new Float32Array(n);
    this.tiltRange = new Float32Array(n);
    this.motor = new Float32Array(n * 4);
    // keep physics state of fixtures that survive a rebuild (no snapping on every edit)
    const oldState = this.state;
    const oldIds = new Map<string, number>();
    for (let i = 0; i < prevIds.length; i++) oldIds.set(prevIds[i], i);
    const oldInt = this.elemInt;
    this.state = new Float32Array(n * PS);
    this.beamOut = new Float32Array(n * 6);
    this.flags = new Uint8Array(n);
    this.screenElem.clear();
    this.primaryBeams = 0;
    this.cellBeams = 0;
    this.hasSmoke = false;
    const cells: number[] = [];
    const cellEl: number[] = [];
    const byId = new Map(show.fixtures.map((f) => [f.id, f] as const));

    // pass 1: owners + static parts
    for (let i = 0; i < n; i++) {
      const lf = fx[i];
      const f = byId.get(lf.id);
      const p: FixtureProfile = lf.profile;
      const k = KIND_CODE[p.kind] ?? K.GENERIC;
      this.kind[i] = k;
      this.elemBase[i] = lf.elementBase;
      this.elemCount[i] = lf.elementCount;
      const ph = p.physical;
      const od = ph && ph.dims && ph.dims[0] > 0.01 && ph.dims[1] > 0.01 && ph.dims[2] > 0.01 ? ph.dims : DEFAULT_DIMS[k];
      const W = od[0], H = od[1], D = od[2];
      const natural = k === K.MH || k === K.SMOKE || k === K.HAZER || k === K.FAN || k === K.SCREEN;
      const X = W, Y = natural ? H : D, Z = natural ? D : H;
      this.dims[i * 3] = X;
      this.dims[i * 3 + 1] = Y;
      this.dims[i * 3 + 2] = Z;
      const ba = ph?.beamAngle;
      this.angMin[i] = ba && ba[0] > 0 ? ba[0] : DEFAULT_ANGLE[k];
      this.angMax[i] = ba && ba[1] > 0 ? ba[1] : this.angMin[i];
      this.output[i] = ph?.output && ph.output > 0 ? ph.output : 1;
      const src = ph?.source ?? "led";
      this.source[i] = src === "discharge" ? 1 : src === "halogen" ? 2 : src === "led" ? 0 : 3;
      this.panRange[i] = ph?.panRange && ph.panRange > 0 ? ph.panRange : k === K.SCAN ? 170 : 540;
      this.tiltRange[i] = ph?.tiltRange && ph.tiltRange > 0 ? ph.tiltRange : k === K.SCAN ? 100 : 270;
      motorParams(p.kind, this.angMax[i], tA);
      for (let j = 0; j < 4; j++) this.motor[i * 4 + j] = tA[j];
      if (f) this.flags[i] = (f.invertPan ? 1 : 0) | (f.invertTilt ? 2 : 0) | (f.swapPanTilt ? 4 : 0);
      const t = f?.transform ?? { position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] };
      const o = world.addOwner({ kind: "fixture", id: lf.id, index: i, type: p.kind, pickable: k !== K.SCREEN, hangable: false }, t, false);
      this.owner[i] = o;
      if (k === K.SCREEN) {
        if (f?.parentId) this.screenElem.set(f.parentId, lf.elementBase);
        continue;
      }
      world.setBox(o, -X / 2, 0, -Z / 2, X / 2, Y, Z / 2);
      const bc = BODY;
      switch (k) {
        case K.MH: {
          const bh = Y * 0.18;
          world.part("box", o, 0, bh / 2, 0, X, bh, Z * 0.92, bc[0], bc[1], bc[2], 0.35);
          // display window on the base
          world.part("box", o, 0, bh * 0.55, Z * 0.46 + 0.002, X * 0.22, bh * 0.35, 0.004, 0.01, 0.01, 0.01, 0.8, 0.05, 0.12, 0.25);
          this.pivot[i] = Y * 0.63;
          this.primaryBeams++;
          break;
        }
        case K.SCAN: {
          world.part("box", o, 0, Y * 0.42, 0, X, Y * 0.84, Z, bc[0], bc[1], bc[2], 0.35);
          world.part("box", o, 0, Y * 0.87, -Z * 0.4, X * 0.5, Y * 0.06, Z * 0.15, bc[0], bc[1], bc[2], 0.35);
          this.pivot[i] = Y * 0.9;
          this.primaryBeams++;
          break;
        }
        case K.PAR:
        case K.DIMMER:
        case K.GENERIC: {
          const r = Math.min(X, Z) * 0.45;
          if (k === K.GENERIC) world.part("box", o, 0, Y / 2, 0, X, Y, Z, bc[0], bc[1], bc[2], 0.3);
          else world.part("cyl", o, 0, Y / 2, 0, r * 2, Y, r * 2, bc[0] * 1.2, bc[1] * 1.2, bc[2] * 1.2, 0.55);
          // mounting bracket
          world.part("box", o, 0, 0.012, 0, X * 0.95, 0.024, 0.04, 0.03, 0.03, 0.032, 0.5);
          world.part("box", o, X * 0.47, Y * 0.3, 0, 0.012, Y * 0.6, 0.04, 0.03, 0.03, 0.032, 0.5);
          world.part("box", o, -X * 0.47, Y * 0.3, 0, 0.012, Y * 0.6, 0.04, 0.03, 0.03, 0.032, 0.5);
          this.pivot[i] = Y;
          this.primaryBeams++;
          break;
        }
        case K.FLOWER: {
          world.part("box", o, 0, Y * 0.35, 0, X, Y * 0.7, Z, bc[0], bc[1], bc[2], 0.3);
          this.pivot[i] = Y * 0.75;
          this.primaryBeams++;
          break;
        }
        case K.LASER: {
          world.part("box", o, 0, Y / 2, 0, X, Y, Z, bc[0], bc[1], bc[2], 0.4);
          this.pivot[i] = Y;
          break;
        }
        case K.SMOKE:
        case K.HAZER: {
          world.part("box", o, 0, Y / 2, 0, X, Y, Z, 0.03, 0.03, 0.035, 0.4);
          const nr = k === K.SMOKE ? 0.06 : 0.09;
          m34TRxS(world.tl, 0, 0, Y * 0.55, Z / 2 + 0.05, Math.PI / 2, nr, 0.1, nr);
          world.partM("cylLow", o, 0.1, 0.1, 0.1, 0.7);
          this.pivot[i] = Y * 0.55;
          this.hasSmoke = true;
          break;
        }
        case K.FAN: {
          world.part("box", o, 0, Y / 2, 0, X, Y, Z * 0.25, 0.02, 0.02, 0.022, 0.3);
          this.pivot[i] = Y / 2;
          break;
        }
        default: {
          // bars, matrix, strobe, blinder: body box, cells on the +Y face
          world.part("box", o, 0, Y / 2, 0, X, Y, Z, bc[0], bc[1], bc[2], 0.35);
          this.pivot[i] = Y;
          break;
        }
      }
      // cells (emitting elements on the front face)
      const cs = cells.length / 3;
      this.cellStart[i] = cs;
      if (k === K.WASHBAR || k === K.PIXBAR || k === K.MATRIX || k === K.STROBE || k === K.BLINDER) {
        const mx = p.matrix;
        const pix = mx && lf.elementCount > 1 ? mx.positions.length : 0;
        let nx = 1, nz = 1;
        if (pix > 0 && mx) {
          nx = Math.max(1, mx.pixelCount[0]);
          nz = Math.max(1, mx.pixelCount[1]);
          for (let c = 0; c < pix; c++) {
            const q = mx.positions[c];
            cells.push(q[0] * X, Y + 0.003, -q[1] * Z);
            cellEl.push(c + 1 < lf.elementCount ? c + 1 : 0);
          }
        } else {
          let cnt = k === K.WASHBAR ? Math.max(3, Math.round(X / 0.11)) : k === K.PIXBAR ? 8 : k === K.BLINDER ? Math.max(1, Math.round(X / Math.max(0.05, Z))) : k === K.MATRIX ? 0 : 1;
          if (k === K.MATRIX) {
            nx = 5;
            nz = 5;
            for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) { cells.push((a / 5 - 0.4) * X, Y + 0.003, (b / 5 - 0.4) * Z); cellEl.push(0); }
            cnt = 0;
          }
          nx = Math.max(nx, cnt);
          for (let c = 0; c < cnt; c++) {
            cells.push(((c + 0.5) / cnt - 0.5) * X, Y + 0.003, 0);
            cellEl.push(0);
          }
        }
        const cc = cells.length / 3 - cs;
        this.cellCount[i] = cc;
        this.cellDisc[i] = k === K.BLINDER ? 1 : 0;
        // cell size stored in pivot slot? keep in dims-derived values at runtime
        this.slot[i * 4 + 3] = nx * 1000 + nz; // packed grid for cell sizing
        if (k === K.STROBE && cc === 1) this.primaryBeams++;
        else if (k === K.WASHBAR && pix === 0) this.primaryBeams++;
        else if (k === K.BLINDER || k === K.PIXBAR || k === K.MATRIX) this.cellBeams += cc;
        else this.primaryBeams++;
      }
    }
    this.cellPos = new Float32Array(cells);
    this.cellElem = new Int32Array(cellEl);

    // pass 2: dynamic instances (after all static parts so they live at the end of each batch)
    world.markDynamicStart();
    const B = world.batches;
    for (let i = 0; i < n; i++) {
      const o = this.owner[i];
      const s4 = i * 4;
      switch (this.kind[i]) {
        case K.MH:
          this.slot[s4] = B.yoke.add(o, tA, 0, 0.02, 0.021, 0.024, 0.4, 0, 0, 0, 0);
          this.slot[s4 + 1] = B.head.add(o, tA, 0, 0.02, 0.021, 0.024, 0.45, 0, 0, 0, 0);
          this.slot[s4 + 2] = B.disc.add(o, tA, 0, 0.05, 0.05, 0.06, 1.0, 0, 0, 0, 0);
          break;
        case K.SCAN:
          this.slot[s4] = B.box.add(o, tA, 0, 0.6, 0.62, 0.66, 1.0, 0, 0, 0, 0);
          this.slot[s4 + 2] = B.disc.add(o, tA, 0, 0.05, 0.05, 0.06, 1.0, 0, 0, 0, 0);
          break;
        case K.PAR:
        case K.DIMMER:
        case K.GENERIC:
        case K.LASER:
          this.slot[s4 + 2] = B.disc.add(o, tA, 0, 0.05, 0.05, 0.06, 1.0, 0, 0, 0, 0);
          break;
        case K.FLOWER:
          this.slot[s4 + 2] = B.sphere.add(o, tA, 0, 0.05, 0.05, 0.06, 1.0, 0, 0, 0, 0);
          break;
        case K.FAN:
          this.slot[s4] = B.box.add(o, tA, 0, 0.05, 0.05, 0.055, 0.3, 0, 0, 0, 0);
          this.slot[s4 + 1] = B.box.add(o, tA, 0, 0.05, 0.05, 0.055, 0.3, 0, 0, 0, 0);
          break;
        default:
          break;
      }
      const cc = this.cellCount[i];
      if (cc > 0) {
        const batch = this.cellDisc[i] ? B.disc : B.box;
        let first = -1;
        for (let c = 0; c < cc; c++) {
          const idx = batch.add(o, tA, 0, 0.04, 0.04, 0.045, 1.0, 0, 0, 0, 0);
          if (first < 0) first = idx;
        }
        this.slot[s4 + 2] = first; // first cell instance index
      }
    }
    this.elemInt = new Float32Array(layout.elementCount);
    for (let i = 0; i < n; i++) {
      const j = oldIds.get(this.ids[i]);
      if (j === undefined || (j + 1) * PS > oldState.length) continue;
      for (let q = 0; q < PS; q++) this.state[i * PS + q] = oldState[j * PS + q];
      const ob = oldBase[j];
      if (ob + this.elemCount[i] <= oldInt.length) for (let q = 0; q < this.elemCount[i]; q++) this.elemInt[this.elemBase[i] + q] = oldInt[ob + q];
    }
  }

  /**
   * Per-frame update. vis = latest visual state (may be shorter than needed -> treated as dark).
   * perCell: emit one beam per pixel cell (else one merged beam per pixel fixture).
   */
  update(dt: number, time: number, vis: Float32Array, world: World, beams: BeamBuffer, lasers: LaserBuffer, haze: HazeSim, perCell: boolean, laserPx: number): void {
    const n = this.n;
    const W = world.ownerM;
    const sel = world.ownerSel;
    const B = world.batches;
    const st = this.state;
    this.time = time;
    const vlen = vis.length;
    const kk = 1 - Math.exp(-dt / 0.06);
    for (let i = 0; i < n; i++) {
      const k = this.kind[i];
      const o = this.owner[i];
      const wo = o * 12;
      const so = i * PS;
      const e0 = this.elemBase[i] * V_STRIDE;
      const ok = e0 + V_STRIDE <= vlen;
      const s4 = i * 4;
      const isSel = sel[o];
      const X = this.dims[i * 3], Y = this.dims[i * 3 + 1], Z = this.dims[i * 3 + 2];
      let I = ok ? vis[e0 + V.Intensity] : 0;
      let r = ok ? vis[e0 + V.R] : 0, g = ok ? vis[e0 + V.G] : 0, b = ok ? vis[e0 + V.B] : 0;
      if (ok) {
        const uv = vis[e0 + V.UV];
        if (uv > 0) {
          r += uv * 0.22;
          b += uv * 0.65;
          if (I < uv) I = Math.max(I, uv);
        }
      }
      // ---- strobe
      let strobe = 1;
      const hz = ok ? vis[e0 + V.StrobeHz] : 0;
      if (hz > 0) {
        let mode = vis[e0 + V.StrobeMode];
        if (mode <= 0) mode = 1;
        const ph0 = st[so + 4];
        const ph1 = ph0 + hz * dt;
        if (Math.floor(ph1) !== Math.floor(ph0)) st[so + 5] = this.rand();
        st[so + 4] = ph1;
        strobe = strobeShape(mode, hz, ph1, st[so + 5]);
      }
      // ---- intensity response by lamp type
      const srcType = this.source[i];
      const e0i = this.elemBase[i];
      const ie = this.elemInt;
      if (srcType === 2) {
        const target = I * strobe;
        const cur = ie[e0i];
        const tau = target > cur ? 0.12 : 0.3;
        ie[e0i] = cur + (target - cur) * (1 - Math.exp(-dt / tau));
        I = ie[e0i] * (0.55 + 0.45 * Math.min(1, ie[e0i] * 2)); // warm, dim filament glow
        strobe = 1;
        // halogen colour shift when dim
        const warm = 1 - Math.min(1, ie[e0i] * 1.5);
        g *= 1 - warm * 0.35;
        b *= 1 - warm * 0.7;
      } else {
        const cur = ie[e0i];
        ie[e0i] = srcType === 1 ? I : cur + (I - cur) * kk;
        I = ie[e0i];
      }
      const emit = I * strobe;
      // ---- rotations
      if (ok) {
        st[so + 6] += vis[e0 + V.GoboRot] * 6.2831853 * dt;
        st[so + 7] += vis[e0 + V.PrismRot] * 6.2831853 * dt;
        st[so + 8] += (vis[e0 + V.FxRot] + (k === K.FLOWER ? vis[e0 + V.PanCont] + vis[e0 + V.MacroSpeed] * (vis[e0 + V.Macro] > 0 ? 0.6 : 0) : 0)) * 6.2831853 * dt;
        st[so + 10] += vis[e0 + V.Fan] * 25 * dt;
      }
      const lr = r * emit, lg = g * emit, lb = b * emit;
      const lumi = lr > lg ? (lr > lb ? lr : lb) : lg > lb ? lg : lb;
      const out = this.output[i];

      if (k === K.MH || k === K.SCAN) {
        // ---- motors
        let tp = ok ? vis[e0 + V.Pan] : 0;
        let tt = ok ? vis[e0 + V.Tilt] : 0;
        const hp = this.panRange[i] * 0.5, ht = this.tiltRange[i] * 0.5;
        tp = clamp(tp, -hp, hp);
        tt = clamp(tt, -ht, ht);
        let spd = ok ? vis[e0 + V.PTSpeed] : 1;
        if (!(spd > 0)) spd = 1;
        const sf = 0.03 + 0.97 * spd * spd;
        const mo = i * 4;
        if (st[so + 11] === 0) {
          st[so] = tp; st[so + 1] = 0; st[so + 2] = tt; st[so + 3] = 0; st[so + 11] = 1;
        }
        const pc = ok ? vis[e0 + V.PanCont] : 0;
        const tc = ok ? vis[e0 + V.TiltCont] : 0;
        if (pc !== 0) {
          let pp = st[so] + pc * 360 * dt;
          if (pp > 180) pp -= 360;
          else if (pp < -180) pp += 360;
          st[so] = pp;
        } else motorStep(st, so, tp, this.motor[mo] * sf, this.motor[mo + 1] * sf, dt);
        if (tc !== 0) {
          let tq = st[so + 2] + tc * 360 * dt;
          if (tq > ht) tq -= 2 * ht;
          else if (tq < -ht) tq += 2 * ht;
          st[so + 2] = tq;
        } else motorStep(st, so + 2, tt, this.motor[mo + 2] * sf, this.motor[mo + 3] * sf, dt);
        const pan = st[so] * DEG, tilt = st[so + 2] * DEG;
        let lensOff: number;
        let dia: number;
        if (k === K.MH) {
          const bh = Y * 0.18, piv = this.pivot[i];
          dia = Math.min(X * 0.62, Z * 0.95);
          const len = Y * 0.5;
          // yoke
          m34TRyS(tA, 0, 0, bh, 0, pan, X * 0.92, piv - bh, Z * 0.62);
          m34Mul(W, wo, tA, 0, tB, 0);
          B.yoke.setDyn(this.slot[s4], tB, 0, 0, 0, 0, isSel);
          // head frame
          m34PanTilt(tA, 0, 0, piv, 0, pan, tilt);
          m34Mul(W, wo, tA, 0, tH, 0);
          m34TS(tA, 0, 0, 0, 0, dia, len, dia);
          m34Mul(tH, 0, tA, 0, tB, 0);
          B.head.setDyn(this.slot[s4 + 1], tB, 0, 0, 0, 0, isSel);
          lensOff = len * 0.5 + 0.004;
        } else {
          // scanner: mirror plate oriented on the bisector of the body axis and the beam
          const p = pan, t = tilt;
          const ct = Math.cos(t);
          const dxl = ct * Math.sin(p), dyl = ct * Math.cos(p), dzl = Math.sin(t);
          let nx = dxl, ny = dyl + 1, nz = dzl;
          const nl = Math.hypot(nx, ny, nz) || 1;
          nx /= nl; ny /= nl; nz /= nl;
          // x axis = normalize(cross(n, z)), z axis = cross(x, n)
          let axx = ny, axy = -nx, axz = 0;
          const al = Math.hypot(axx, axy) || 1;
          axx /= al; axy /= al;
          const azx = axy * nz - axz * ny, azy = axz * nx - axx * nz, azz = axx * ny - axy * nx;
          const piv = this.pivot[i];
          const sx = X * 0.7, sy = 0.012, sz = Z * 0.6;
          tA[0] = axx * sx; tA[1] = nx * sy; tA[2] = azx * sz; tA[3] = 0;
          tA[4] = axy * sx; tA[5] = ny * sy; tA[6] = azy * sz; tA[7] = piv;
          tA[8] = axz * sx; tA[9] = nz * sy; tA[10] = azz * sz; tA[11] = 0;
          m34Mul(W, wo, tA, 0, tB, 0);
          B.box.setDyn(this.slot[s4], tB, 0, 0, 0, 0, isSel);
          // beam frame: columns (u, dir, -) built from dir
          // u = normalize(cross(dir, z_local)) fallback x
          let ux = dyl, uy = -dxl, uz = 0;
          const ul = Math.hypot(ux, uy);
          if (ul < 1e-4) { ux = 1; uy = 0; } else { ux /= ul; uy /= ul; }
          const wx = uy * dzl - uz * dyl, wy = uz * dxl - ux * dzl, wz = ux * dyl - uy * dxl;
          tA[0] = ux; tA[1] = dxl; tA[2] = wx; tA[3] = 0;
          tA[4] = uy; tA[5] = dyl; tA[6] = wy; tA[7] = piv;
          tA[8] = uz; tA[9] = dzl; tA[10] = wz; tA[11] = 0;
          m34Mul(W, wo, tA, 0, tH, 0);
          dia = Math.min(X, Z) * 0.25;
          lensOff = 0.01;
        }
        // lens
        m34TS(tA, 0, 0, lensOff, 0, dia * 0.82, 1, dia * 0.82);
        m34Mul(tH, 0, tA, 0, tB, 0);
        const le = LENS_E * Math.sqrt(out);
        B.disc.setDyn(this.slot[s4 + 2], tB, 0, lr * le, lg * le, lb * le, 0);
        const dx = tH[1], dy = tH[5], dz = tH[9];
        const px = tH[3] + dx * lensOff, py = tH[7] + dy * lensOff, pz = tH[11] + dz * lensOff;
        const bo = i * 6;
        this.beamOut[bo] = px; this.beamOut[bo + 1] = py; this.beamOut[bo + 2] = pz;
        this.beamOut[bo + 3] = dx; this.beamOut[bo + 4] = dy; this.beamOut[bo + 5] = dz;
        if (lumi > 0.002) this.emitBeam(i, e0, vis, beams, px, py, pz, dx, dy, dz, tH[0], tH[4], tH[8], lr, lg, lb, 0);
        continue;
      }

      // ---------------- fixed fixtures: world dir = +Y column, u = +X column
      const dx = W[wo + 1], dy = W[wo + 5], dz = W[wo + 9];
      const ux = W[wo], uy = W[wo + 4], uz = W[wo + 8];
      const piv = this.pivot[i];
      const px = W[wo + 3] + dx * piv, py = W[wo + 7] + dy * piv, pz = W[wo + 11] + dz * piv;
      const bo = i * 6;
      this.beamOut[bo] = px; this.beamOut[bo + 1] = py; this.beamOut[bo + 2] = pz;
      this.beamOut[bo + 3] = dx; this.beamOut[bo + 4] = dy; this.beamOut[bo + 5] = dz;

      switch (k) {
        case K.PAR:
        case K.DIMMER:
        case K.GENERIC: {
          const rr = Math.min(X, Z) * (k === K.GENERIC ? 0.4 : 0.42) * 2;
          m34TS(tA, 0, 0, Y + 0.002, 0, rr, 1, rr);
          m34Mul(W, wo, tA, 0, tB, 0);
          const le = LENS_E * 0.6 * Math.sqrt(out);
          B.disc.setDyn(this.slot[s4 + 2], tB, 0, lr * le, lg * le, lb * le, 0);
          if (lumi > 0.002) this.emitBeam(i, e0, vis, beams, px, py, pz, dx, dy, dz, ux, uy, uz, lr, lg, lb, 0);
          break;
        }
        case K.FLOWER: {
          m34TS(tA, 0, 0, Y * 0.7, 0, X * 0.55, Y * 0.5, X * 0.55);
          m34Mul(W, wo, tA, 0, tB, 0);
          const le = LENS_E * 0.5;
          B.sphere.setDyn(this.slot[s4 + 2], tB, 0, lr * le, lg * le, lb * le, 0);
          if (lumi > 0.002) {
            const ang = 70;
            const tc = Math.tan(ang * 0.5 * DEG);
            const f = (LIGHT_K * out * 6) / (3.1416 * tc * tc + 0.03);
            const rot = st[so + 8];
            const c = Math.cos(rot), s = Math.sin(rot);
            // rotate u around dir by the motor phase
            const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
            beams.push(px, py, pz, dx, dy, dz, ux * c + vx * s, uy * c + vy * s, uz * c + vz * s, 30, tc, lr * f, lg * f, lb * f, GOBO_FLOWER, 0, 0, 0, 0.08, 1.4, 0.6, 0, 0);
          }
          break;
        }
        case K.LASER: {
          m34TS(tA, 0, 0, Y + 0.002, 0, 0.035, 1, 0.035);
          m34Mul(W, wo, tA, 0, tB, 0);
          B.disc.setDyn(this.slot[s4 + 2], tB, 0, lr * 40, lg * 40, lb * 40, 0);
          if (lumi > 0.002) this.emitLaser(i, e0, vis, W, wo, lasers, px, py, pz, lr, lg, lb, laserPx, time);
          break;
        }
        case K.SMOKE:
        case K.HAZER: {
          if (!ok) break;
          const fog = vis[e0 + V.Fog];
          if (fog > 0.001) {
            // nozzle (local 0, piv, Z/2+0.1), jet along local +Z
            const jx = W[wo + 2], jy = W[wo + 6], jz = W[wo + 10];
            const nzl = Z / 2 + 0.12;
            const nx = W[wo + 3] + W[wo + 1] * piv + jx * nzl;
            const ny = W[wo + 7] + W[wo + 5] * piv + jy * nzl;
            const nz = W[wo + 11] + W[wo + 9] * piv + jz * nzl;
            if (k === K.SMOKE) haze.emitSmoke(i, nx, ny, nz, jx, jy, jz, fog, dt);
            else {
              const fan = vis[e0 + V.Fan];
              haze.emitHaze(nx, ny, nz, fog * (fan > 0 ? 0.4 + 0.6 * fan : 1), dt);
            }
          }
          break;
        }
        case K.FAN: {
          const a = st[so + 10];
          for (let q = 0; q < 2; q++) {
            m34TRzS(tA, 0, 0, Y / 2, Z * 0.14, a + q * 1.5708, X * 0.85, X * 0.12, 0.012);
            m34Mul(W, wo, tA, 0, tB, 0);
            B.box.setDyn(this.slot[s4 + q], tB, 0, 0, 0, 0, isSel);
          }
          break;
        }
        default: {
          // bars / matrix / strobe / blinder: per-cell emissive (+ beams)
          const cc = this.cellCount[i];
          if (cc === 0) break;
          const grid = this.slot[s4 + 3];
          const gx = Math.max(1, Math.floor(grid / 1000)), gz = Math.max(1, grid % 1000);
          const disc = this.cellDisc[i] === 1;
          const batch = disc ? B.disc : B.box;
          const cw = disc ? Math.min(X / gx, Z / gz) * 0.82 : (X / gx) * (k === K.STROBE ? 0.9 : 0.82);
          const ch = disc ? cw : (Z / gz) * (k === K.STROBE ? 0.6 : 0.82);
          const first = this.slot[s4 + 2];
          const cs = this.cellStart[i];
          // per-cell beams for linear bars & blinders; 2D matrices merge into one soft beam (their cells are
          // not distinguishable in haze and N wide cones facing the audience would cost a lot of fill)
          const isPix = k === K.PIXBAR || k === K.BLINDER;
          const ce = k === K.STROBE ? CELL_E * 4 : k === K.BLINDER ? CELL_E * 1.5 : CELL_E;
          let sr = 0, sg = 0, sb = 0;
          const ang = this.angMin[i];
          const tc = Math.tan(clamp(ang, 1, 150) * 0.5 * DEG);
          const perCellOut = out / Math.max(1, cc);
          const mergedOut = k === K.MATRIX || k === K.WASHBAR || k === K.STROBE ? out : perCellOut * cc;
          const fc = (LIGHT_K * perCellOut * (k === K.BLINDER ? 2.5 : 4)) / (3.1416 * tc * tc + 0.03);
          for (let c = 0; c < cc; c++) {
            const ci = cs + c;
            const eo = this.cellElem[ci];
            let cr = lr, cg = lg, cb = lb;
            if (eo > 0) {
              const ge = this.elemBase[i] + eo;
              const ve = ge * V_STRIDE;
              if (ve + V_STRIDE <= vlen) {
                let ii = vis[ve + V.Intensity];
                if (srcType === 2) {
                  const cur = ie[ge];
                  const target = ii * strobe;
                  ie[ge] = cur + (target - cur) * (1 - Math.exp(-dt / (target > cur ? 0.12 : 0.3)));
                  ii = ie[ge];
                  cr = vis[ve + V.R] * ii; cg = vis[ve + V.G] * ii * (0.65 + 0.35 * Math.min(1, ii * 1.5)); cb = vis[ve + V.B] * ii * (0.3 + 0.7 * Math.min(1, ii * 1.5));
                } else {
                  const cur = ie[ge];
                  ie[ge] = cur + (ii - cur) * kk;
                  ii = ie[ge] * strobe;
                  cr = vis[ve + V.R] * ii; cg = vis[ve + V.G] * ii; cb = vis[ve + V.B] * ii;
                }
              } else {
                cr = cg = cb = 0;
              }
            }
            const cpx = this.cellPos[ci * 3], cpy = this.cellPos[ci * 3 + 1], cpz = this.cellPos[ci * 3 + 2];
            if (disc) {
              m34TS(tA, 0, cpx, cpy, cpz, cw, 1, cw);
            } else {
              m34TS(tA, 0, cpx, cpy, cpz, cw, 0.006, ch);
            }
            m34Mul(W, wo, tA, 0, tB, 0);
            batch.setDyn(first + c, tB, 0, cr * ce, cg * ce, cb * ce, 0);
            if (isPix && perCell) {
              const cl = cr > cg ? (cr > cb ? cr : cb) : cg > cb ? cg : cb;
              if (cl > 0.002) {
                const wx = tB[3], wy = tB[7], wz = tB[11];
                beams.push(wx, wy, wz, dx, dy, dz, ux, uy, uz, 15, tc, cr * fc, cg * fc, cb * fc, 0, 0, 0, 0, 0.75, k === K.BLINDER ? 0.35 : 0.5, 0, 0, 0.55);
              }
            } else {
              sr += cr; sg += cg; sb += cb;
            }
          }
          if (!(isPix && perCell)) {
            const sl = sr > sg ? (sr > sb ? sr : sb) : sg > sb ? sg : sb;
            if (sl > 0.002) {
              // merged beam: bars spread along X -> slightly wider soft beam
              const wide = Math.tan(clamp(ang + (k === K.STROBE ? 0 : 10), 1, 150) * 0.5 * DEG);
              const f = ((LIGHT_K * mergedOut * (k === K.STROBE ? 3 : 4)) / (3.1416 * wide * wide + 0.03)) / Math.max(1, cc);
              const vol = k === K.STROBE ? 0.25 : 0.5;
              const rng = k === K.STROBE ? 20 : 18;
              beams.push(px + dx * 0.004, py + dy * 0.004, pz + dz * 0.004, dx, dy, dz, ux, uy, uz, rng, wide, sr * f, sg * f, sb * f, 0, 0, 0, 0, 0.8, vol, 0, 0, 0.5);
            }
          }
          break;
        }
      }
    }
  }

  /** main beam of moving heads / scanners / pars */
  private emitBeam(i: number, e0: number, vis: Float32Array, beams: BeamBuffer, px: number, py: number, pz: number, dx: number, dy: number, dz: number, ux: number, uy: number, uz: number, r: number, g: number, b: number, _unused: number): void {
    const st = this.state, so = i * PS;
    let ang = vis[e0 + V.BeamAngle];
    if (!(ang > 0)) ang = (this.angMin[i] + this.angMax[i]) * 0.5;
    let iris = vis[e0 + V.Iris];
    if (!(iris > 0)) iris = 1;
    ang *= 0.2 + 0.8 * iris;
    const frost = clamp(vis[e0 + V.Frost], 0, 1);
    let focus = vis[e0 + V.Focus];
    if (!(focus >= 0 && focus <= 1)) focus = 0.5;
    const tc = Math.tan(clamp(ang, 0.5, 150) * 0.5 * DEG);
    const k = this.kind[i];
    const wash = ang > 18 && k === K.MH;
    const soft = clamp(0.035 + frost * 0.75 + (wash ? 0.25 : 0) + (k === K.PAR || k === K.DIMMER ? 0.4 : 0) + (ang > 30 ? 0.1 : 0), 0.03, 0.95);
    const hot = clamp(0.2 + frost * 0.3 + (wash ? 0.35 : 0), 0, 0.9);
    let gobo = vis[e0 + V.GoboHash] | 0;
    if (gobo <= 0 && vis[e0 + V.Gobo] > 0) gobo = (((vis[e0 + V.Gobo] | 0) - 1) % 15) + 1;
    if (gobo > 15) gobo = ((gobo - 1) % 15) + 1;
    let ga = st[so + 6];
    const shake = vis[e0 + V.GoboShake];
    if (shake > 0) ga += Math.sin(this.time * 25) * 0.3 * shake;
    const facets = vis[e0 + V.PrismFacets] > 0 ? Math.max(2, Math.min(8, vis[e0 + V.PrismFacets] | 0)) : 0;
    const blur = Math.abs(focus - 0.5) * 5 + frost * 4;
    const out = this.output[i];
    const f = (LIGHT_K * out * 4) / (3.1416 * tc * tc + 0.03) / (1 + frost * 1.5);
    const range = k === K.PAR || k === K.DIMMER ? 25 : 40;
    beams.push(px, py, pz, dx, dy, dz, ux, uy, uz, range, tc, r * f, g * f, b * f, gobo, ga, facets, st[so + 7], soft, 1, blur, 0.85, hot);
  }

  private emitLaser(i: number, e0: number, vis: Float32Array, W: Float32Array, wo: number, lasers: LaserBuffer, px: number, py: number, pz: number, r: number, g: number, b: number, px1: number, time: number): void {
    const st = this.state, so = i * PS;
    const macro = vis[e0 + V.Macro] | 0;
    const pattern = macro <= 0 ? 0 : (macro - 1) % 4;
    let size = vis[e0 + V.FxSize];
    if (!(size >= 0)) size = 0.5;
    const roll = st[so + 8];
    // local frame: fwd = +Y, right = +X, up = -Z
    const fx = W[wo + 1], fy = W[wo + 5], fz = W[wo + 9];
    const rx = W[wo], ry = W[wo + 4], rz = W[wo + 8];
    const qx = -W[wo + 2], qy = -W[wo + 6], qz = -W[wo + 10];
    const L = 45;
    const inten = 3;
    let n: number, half: number;
    switch (pattern) {
      case 1: n = 24; half = (3 + size * 30) * DEG; break;
      case 2: n = 48; half = (2 + size * 18) * DEG; break;
      case 3: n = 3; half = (5 + size * 50) * DEG; break;
      default: n = 14; half = (5 + size * 45) * DEG; break;
    }
    const sweepSpeed = 0.5 + vis[e0 + V.MacroSpeed] * 2;
    for (let j = 0; j < n; j++) {
      let a: number, phi: number;
      if (pattern === 0) {
        // fan in a plane rolled around the forward axis
        a = ((j / (n - 1)) * 2 - 1) * half;
        phi = roll;
      } else if (pattern === 3) {
        // sweep: a few beams scanning left-right
        a = Math.sin(time * sweepSpeed * 3.1416 + roll + j * 0.35) * half;
        phi = roll * 0.2 + j * 0.05;
      } else {
        a = half;
        phi = roll + (j / n) * 6.2831853;
      }
      const ca = Math.cos(a), sa = Math.sin(a), cp = Math.cos(phi), sp = Math.sin(phi);
      const dx = fx * ca + (rx * cp + qx * sp) * sa;
      const dy = fy * ca + (ry * cp + qy * sp) * sa;
      const dz = fz * ca + (rz * cp + qz * sp) * sa;
      lasers.push(px, py, pz, px + dx * L, py + dy * L, pz + dz * L, px1, inten, r, g, b);
    }
  }
}
