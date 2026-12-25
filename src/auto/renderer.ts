/**
 * Draws the current scene on every single light, every engine tick: intensity patterns in space and time locked
 * to the predicted beat, darkness (which lights stay off), colour, and beam geometry computed in world space.
 * Includes the flash limiter for the whole room. No allocation per frame.
 */
import { compactness, PICTURES, pictures } from "./ensemble.ts";
import { BOOK, chapterOf, heightOf, light as lightOf, lightIn, LOOKS, makeTeams, move as moveOf, stepOf, storyOf, type Look, type LookId, turned, type Teams } from "./cues.ts";
import { chooseFigure, lit, type Figure } from "./figure.ts";
import { choosePlay, playLevel, playTint } from "./support.ts";
import { burstOf, flashing, zoneOf } from "./flash.ts";
import { cellAt, RIFF, speak, type Voice } from "./riff.ts";
import { A, L_STRIDE } from "../core/attributes.ts";
import type { Analyzer } from "./analyzer.ts";
import type { Director } from "./director.ts";
import { mulberry, PatternNet } from "./nets.ts";
import { aimDir, laserRoom, type Rig } from "./rig.ts";
import { panTiltDir } from "../viz/kinematics.ts";
import { CLEAR, isMirror } from "./scene.ts";
import type { AutoParams, DimPattern, RoleId } from "./types.ts";

const TAU = Math.PI * 2;
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const smooth = (a: number, b: number, x: number): number => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const fract = (x: number): number => x - Math.floor(x);
const hash = (n: number): number => { let x = (n | 0) ^ 0x9e3779b9; x = Math.imul(x ^ (x >>> 16), 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };

export interface Venue {
  /** the performer */
  stage: [number, number, number];
  /** middle of the audience, at head height */
  crowd: [number, number, number];
  /** the frame placed by the operator: beams only go to points inside it. x, z = centre, y = its floor, yaw in degrees */
  area?: { x: number; y: number; z: number; w: number; h: number; d: number; yaw: number };
}

export class Renderer {
  rig: Rig;
  venue: Venue;
  /** fraction of the lights that are on, and mean level (weighted by how much light each kind gives) */
  lit = 0;
  light = 0;
  /** mean level of the lights that fill the room (last seconds) */
  room = 0;
  /** whole-room flashes in the last second (for tests and the UI) */
  flashes = 0;
  /** current pan / tilt per fixture */
  readonly pan: Float32Array;
  readonly tilt: Float32Array;
  readonly level: Float32Array;

  /** the show alone, without the ambient light under it */
  readonly shown: Float32Array;
  private amb = 0;
  private ambGate = 1;
  private mirror = false;
  readonly rgb: Float32Array;
  private target: Float32Array;
  private snapL: Float32Array;
  private snapC: Float32Array;
  private rank: Float32Array;
  private fixLevel: Float32Array;
  private crowdMix: Float32Array;
  private weight: Float32Array;
  private netB: Float32Array;
  private netH: Float32Array;
  private pn = new PatternNet();
  private pal = new Float32Array(15);
  private palN = 1;
  private palRef: string[] | null = null;
  private sceneNo = -1;
  private fade = 1;
  private cut = 0.4;
  private fill = 0;
  private motion = 0;
  private netTime = 0;
  private morphIn = 0;
  private pt = new Float32Array(2);
  private flashAt: Float64Array = new Float64Array(16).fill(-1e9);
  private flashN = 0;
  private lo = 0;
  private hi = 0;
  private rising = false;
  private smokeUntil = -1;
  private smokeNext = 0;
  private lastHit = 0;
  private quiet = 0;
  /** share of each fixture in a "few lights" moment, and whether one is running */
  private solo: Float32Array;
  private soloOn = false;
  private soloPool: number[] = [];
  private soloSeed = -1;
  /** a sentence is being played: position in it, pose of the beams, and light of each half */
  private riffOn = false;
  private riffPose = 0;
  private riffAll = false;
  private meltAt: Float32Array;
  private meltKey = -1;
  /** what develops by itself with the phrases; it stands still while the scene is locked */
  private phraseNo = 0;
  /** number of the bar: by rule, something of the scene is different in every one */
  private take = 0;
  /** the figures of a long groove: the ones of the look, or their relatives, now and in the next bar */
  private bend = false;
  private nextBend = false;
  private riffTurn = 0;
  /** one idea at a time: who leads, who keeps a still light behind, who answers; and where the beams stand */
  private oneIdea = true;
  private pose = 0;
  /** lights inside a strobe open and close at once (2 = white); and the colour a PAR takes from its figure */
  private snap = new Uint8Array(0);
  private tint = new Uint8Array(0);
  private readonly part: Partial<Record<RoleId, "lead" | "answer" | "bed" | "off">> = {};
  private meltMix = 0;
  private voice: Voice = { level: 0, all: true, step: 0, kind: "rest" };
  /** which lights are on in this step, and the figure that decides it */
  private figs = new Map<number, Figure>();
  /** small rigs: how small, the pictures of this sentence, and the one that each light is holding */
  private compact = 0;
  private compactN = -1;
  private pics: number[] = [];
  private picsSeed = NaN;
  private pic: Int32Array;
  private picWant = -1;
  private symmetric = false;
  private clapK: Float32Array;
  private clapC = [1, 1, 1];
  private clapV = 0;
  private clapNo = -1;
  /** heads that have to go to another place do it with the light off: 0 = in place, 1 = waits, 2 = closes, 3 = travels */
  move: Uint8Array;
  private moveT: Float32Array;
  private gate: Float32Array;
  /** normal speed of each head lately, and the place it was asked for in the last frame */
  private own: Float32Array; private wasP: Float32Array; private wasT: Float32Array;
  /** speed of each head now (degrees/s), how long it has been far from its place, and how far it was */
  private velP: Float32Array; private velT: Float32Array; private lag: Float32Array; farWas: Float32Array;
  /** cruising speed of the beams, the same for the whole rig */
  pace = 0;
  /**
   * Relay: when the show changes to another picture the heads that have to move go dark, the washes and LED bars hold the
   * rhythm (`cover`, 0..1) and the heads come back in place on a beat. A change that is known in advance starts one beat before.
   */
  private relayed: Uint8Array;
  private relayKey = "";
  private relayT = 0;
  cover = 0;
  private coverWant = 0;
  private covers = false;
  private nextLook: LookId | null = null;
  private early = false;
  /** the first three beats of a drop: the whole rig strikes, and only then it changes place */
  private impact = false;
  /** beat (from the 1 of the song) in which this part began: looks told in layers count from it */
  private lookFrom = 0;
  /** width of each beam, 0..1: needles that open into a wall of light in the impacts */
  private wide = new Float32Array(0);
  private kept: Float32Array;
  private entering = false;
  private beatS = 0.5;
  private beatPos = 0;
  /** the look of the book on stage (null: the rig is too small, the show is loose or everything is let loose), and its teams */
  look: LookId | null = null;
  private readonly teams: Teams;
  /** where the lights of a look stand in it: bar of the last choice, step and height of a build-up */
  private lookBar = NaN;
  private lookStep = 0;
  private lookOf = "";
  private height = 0;
  private mv = [0, 0];
  /** a strong rhythm is danced twice as fast; it does not change its mind with every bar */
  private agile = false;
  private clapOn = false;
  /** spectrum, slowed down in calm music */
  private soft = new Float32Array(24);
  private col = [0, 0, 0];
  private dir = [0, 1, 0];

  constructor(rig: Rig, venue: Venue) {
    this.rig = rig;
    this.venue = venue;
    const n = rig.count, f = rig.fixtures.length;
    this.teams = makeTeams(rig);
    this.wide = new Float32Array(f).fill(0.3);
    this.relayed = new Uint8Array(f); this.move = new Uint8Array(f); this.moveT = new Float32Array(f); this.gate = new Float32Array(f).fill(1); this.own = new Float32Array(f).fill(25); this.wasP = new Float32Array(f); this.wasT = new Float32Array(f); this.velP = new Float32Array(f); this.velT = new Float32Array(f); this.lag = new Float32Array(f); this.farWas = new Float32Array(f).fill(999); this.kept = new Float32Array(f * 2);
    this.level = new Float32Array(n); this.shown = new Float32Array(n); this.target = new Float32Array(n); this.snapL = new Float32Array(n); this.rank = new Float32Array(f);
    this.netB = new Float32Array(n); this.netH = new Float32Array(n);
    this.rgb = new Float32Array(n * 3).fill(1); this.snapC = new Float32Array(n * 3).fill(1);
    this.pan = new Float32Array(f); this.tilt = new Float32Array(f); this.fixLevel = new Float32Array(f); this.crowdMix = new Float32Array(f).fill(0.5); this.solo = new Float32Array(f); this.clapK = new Float32Array(f); this.meltAt = new Float32Array(f); this.pic = new Int32Array(f).fill(-1);
    this.weight = new Float32Array(n);
    let tot = 0;
    const W: Record<RoleId, number> = { heads: 1, wash: 1, pixels: 0.8, strobes: 4, blinders: 3, lasers: 0.4, screens: 2, smoke: 0 };
    for (let i = 0; i < n; i++) { const o = rig.fixtures[rig.owner[i]]; tot += this.weight[i] = W[o.role] / (o.e1 - o.e0); }
    for (let i = 0; i < n; i++) this.weight[i] /= tot || 1;
    for (const o of rig.fixtures) if (o.movable) this.tilt[rig.fixtures.indexOf(o)] = 20;
  }

  /** start from black */
  clear(): void {
    this.level.fill(0); this.shown.fill(0); this.amb = 0; this.room = 0; this.snapL.fill(0); this.fade = 1; this.sceneNo = -1;
    this.relayed.fill(0); this.relayKey = ""; this.relayT = this.cover = this.coverWant = 0; this.nextLook = null; this.early = false;
    this.move.fill(0); this.gate.fill(1); this.own.fill(25); this.velP.fill(0); this.velT.fill(0); this.lag.fill(0); this.farWas.fill(999); this.pace = 0;
  }

  private setPalette(c: string[]): void {
    this.palRef = c;
    this.palN = Math.max(1, Math.min(5, c.length));
    for (let i = 0; i < this.palN; i++) {
      const v = parseInt((c[i] ?? "#ffffff").slice(1), 16);
      // screen colours to light output
      this.pal[i * 3] = (((v >> 16) & 255) / 255) ** 1.6; this.pal[i * 3 + 1] = (((v >> 8) & 255) / 255) ** 1.6; this.pal[i * 3 + 2] = ((v & 255) / 255) ** 1.6;
    }
  }

  private newScene(d: Director, p: AutoParams): void {
    this.sceneNo = d.sceneNo;
    this.entering = true;
    const s = d.scene!;
    this.snapL.set(this.shown);
    this.snapC.set(this.rgb);
    this.fade = d.play === "drop" ? (p.sync > 0.4 ? 0 : 0.5) : 0;
    if (p.repeat > 0.5 || this.morphIn === 0) this.pn.seed(s.seed);
    else this.pn.target(s.seed);
    this.morphIn = 8;
    this.ranks(s.seed, p);
  }

  private ranks(seed: number, p: AutoParams): void {
    // which lights go dark first: whole groups for a human show, single (symmetric) lights for an inhuman one
    const fx = this.rig.fixtures, r = mulberry(seed ^ 0x51ed);
    const roleKey: Record<string, number> = {}, ih = p.inhuman > CLEAR ? p.inhuman : p.inhuman * 0.4;
    const v = fx.map((f) => {
      roleKey[f.role] ??= r();
      const pair = this.mirror ? Math.min(f.index, f.n - 1 - f.index) : f.index;
      const block = Math.floor(pair / Math.max(1, Math.round(lerp(4, 1, ih))));
      return roleKey[f.role] * (1.1 - ih * 0.8) + hash(seed + block * 7919 + f.role.length * 131) * (0.25 + ih);
    });
    const order = v.map((_, i) => i).filter((i) => fx[i].role !== "smoke").sort((a, b) => v[a] - v[b]);
    // lights with the same value share the rank so that pairs switch together
    order.forEach((i, k) => { this.rank[i] = k > 0 && Math.abs(v[order[k - 1]] - v[i]) < 1e-6 ? this.rank[order[k - 1]] : (k + 1) / order.length; });
  }

  /** claps alone: one group in one colour flashes with each of them, over whatever is on (even over the dark) */
  private claps(d: Director, p: AutoParams, quiet: number): void {
    const { rig, clapK } = this, fx = rig.fixtures;
    // the last instant before a known drop stays black
    const wait = d.dropSure && d.dropIn > 0 && d.dropIn <= 1;
    const v = wait ? 0 : d.clap * smooth(0.15, 0.5, p.sync) * lerp(1, 0.7, quiet);
    if (v <= 0) { if (this.clapOn) { clapK.fill(0); this.clapOn = false; } return; }
    if (!this.clapOn || this.clapNo !== d.clapN) {
      this.clapOn = true;
      this.clapNo = d.clapN;
      clapK.fill(0);
      const seed = d.clapSeed, have = (r: RoleId): boolean => p.roles[r] && fx.some((f) => f.role === r);
      const wash = have("wash"), other: RoleId | null = have("pixels") ? "pixels" : have("heads") ? "heads" : null;
      // washes most of the time
      const role = wash && (other === null || hash(seed) < 0.75) ? "wash" : other ?? (wash ? "wash" : null);
      if (!role) return;
      // all of them, or two halves (inside / outside in a mirrored show) that take turns
      const turns = hash(seed + 1) < 0.4, side = d.clapN & 1;
      for (let k = 0; k < fx.length; k++) {
        const f = fx[k];
        if (f.role !== role) continue;
        const half = this.mirror ? (Math.abs(f.u * 2 - 1) > 0.5 ? 1 : 0) : f.u < 0.5 ? 0 : 1;
        clapK[k] = !turns || f.n < 4 || half === side ? 1 : 0;
      }
      const c = p.colorVar < 0.15 ? 0 : Math.floor(hash(seed + 2) * this.palN) % this.palN;
      for (let i = 0; i < 3; i++) this.clapC[i] = this.pal[c * 3 + i];
    }
    this.clapV = v;
  }

  /**
   * A few lights alone in the dark. Four ways of playing: the same ones all the time, a relay (each one hands over to
   * another place), a group that walks along the row, and two sides that answer each other.
   */
  private few(d: Director, p: AutoParams, beat: number, quiet: number): void {
    const { rig, solo } = this, fx = rig.fixtures, seed = d.fewSeed;
    this.soloOn = false;
    solo.fill(0);
    if (d.few <= 0 || d.hit > 0.35) return;
    if (this.soloSeed !== seed) {
      this.soloSeed = seed;
      // moving heads if there are any; washes that move next; if not, whatever has colour
      const of = (f: (x: Rig["fixtures"][number]) => boolean): number[] => fx.map((_, i) => i).filter((i) => p.roles[fx[i].role] && f(fx[i]));
      const beams = of((x) => x.role === "heads" && x.movable), wash = of((x) => x.role === "wash" && x.movable), rest = of((x) => x.role === "wash" || x.role === "pixels" || x.role === "heads");
      const pool = beams.length > 2 && (wash.length < 3 || hash(seed + 9) < 0.8) ? beams : wash.length > 2 ? wash : rest;
      this.soloPool = pool.sort((a, b) => fx[a].x - fx[b].x);
    }
    const pool = this.soloPool, n = pool.length;
    // with a handful of lights there is nothing to leave out
    if (n < 3) return;
    this.soloOn = true;
    // a mirrored show counts pairs: positions run over the left half only
    const mir = this.mirror, half = mir ? Math.ceil(n / 2) : n;
    const k = Math.max(1, Math.min(half - 1, mir ? Math.round(d.few / 2 - 0.1) : d.few));
    const way = Math.floor(hash(seed) * 4), t = Math.max(0, beat - d.fewBeat);
    const hold = quiet > 0.4 ? 8 : p.speed > 0.6 && d.play !== "break" ? 2 : 4, turn = Math.floor(t / hold);
    const put = (i: number, v: number): void => {
      const a = pool[i];
      solo[a] = Math.max(solo[a], v);
      if (mir) solo[pool[n - 1 - i]] = Math.max(solo[pool[n - 1 - i]], v);
    };
    if (way === 2) {
      // walks to the end and back, soft edges
      const x = (t / hold) * 0.8 + hash(seed + 1) * half, w = (Math.abs((((x / half) % 2) + 2) % 2 - 1)) * (half - 1);
      for (let i = 0; i < half; i++) put(i, smooth(0, 1, k / 2 + 0.5 - Math.abs(i - w) + 0.25));
      return;
    }
    const first = way === 0 ? 0 : turn, gap = Math.max(1, Math.floor(half / k));
    const at = Math.floor(hash(seed + 3 + (way === 1 ? (first % 2) * 101 : 0)) * half);
    // consecutive turns never repeat the place
    const shift = way === 1 ? (turn & 1) % gap : way === 3 ? (turn & 1) * Math.max(1, half >> 1) : 0;
    for (let j = 0; j < k; j++) put((at + shift + (way === 3 ? j : j * gap)) % half, 1);
  }

  /**
   * Some lights go out little by little while others come on, one after another, and the total stays the same. Who goes
   * with whom: side to side, centre and edges, front and back, near neighbours, or families of lights.
   */
  private meltPlan(d: Director): void {
    const m = d.melt!, { rig, meltAt } = this, fx = rig.fixtures, small = this.compact > 0.7, mirror = this.mirror && !small, way = small ? 0 : Math.floor(hash(m.seed) * 5), key = m.seed + (mirror ? 0.5 : 0) + (small ? 0.25 : 0);
    if (key === this.meltKey) return;
    this.meltKey = key;
    const fam: Record<string, number> = { heads: 0, wash: 1, pixels: 2 };
    const pos = (k: number): number => {
      const f = fx[k], side = Math.abs(f.u * 2 - 1);
      switch (mirror && way === 0 ? 1 : way) {
        case 0: return f.u;
        case 1: return side;
        case 2: return rig.nz[f.e0] + side * 0.05;
        case 3: return hash(f.index * 71 + m.seed);
        default: return (fam[f.role] ?? 3) + side * 0.1;
      }
    };
    const order = fx.map((_, i) => i).filter((i) => fx[i].role in fam).sort((a, b) => pos(a) - pos(b) || a - b);
    // the turn of each light, 0..1 around the wheel; twins share it
    order.forEach((k, i) => { meltAt[k] = way === 3 ? (i % m.groups) / m.groups + (Math.floor(i / m.groups) / order.length) * 0.6 : i / order.length; });
    // with a handful of lights the twins must not go together: nobody would be left to take over
    if (mirror) for (const k of order) if (fx[k].twin < k) meltAt[k] = meltAt[fx[k].twin];
  }

  /** hands out the parts among the families: the darker the show, the fewer that take part */
  private cast(lead: number, drop: boolean, want: number, p: AutoParams): void {
    const fams = (["heads", "wash", "pixels"] as const).filter((r) => p.roles[r] && this.rig.fixtures.some((f) => f.role === r));
    const n = fams.length, size = (r: RoleId): number => this.rig.fixtures.filter((f) => f.role === r).length;
    const all = fams.reduce((s, r) => s + size(r), 0), first = Math.min(n - 1, Math.floor(lead * n));
    let sum = 0;
    for (const r of ["heads", "wash", "pixels"] as const) this.part[r] = "off";
    const order = fams.map((_, i) => fams[(first + i) % n]);
    // the beams are the show: with a rhythm they lead or answer, they never sit out
    if (drop && order[2] === "heads") { order[2] = order[1]; order[1] = "heads"; }
    for (let i = 0; i < n; i++) {
      const r = order[i];
      sum += size(r) / all;
      this.part[r] = i === 0 ? "lead" : drop && i === 1 ? "answer" : sum <= 1.12 - want ? "bed" : "off";
    }
  }

  /** what a PAR plays by itself in this phrase */
  private par(f: Rig["fixtures"][number], part: string, menu: Parameters<typeof choosePlay>[2], seed: number, rel: number, locked: boolean, mir: boolean): number {
    const half = mir && f.n > 5, i = half ? Math.min(f.index, f.n - 1 - f.index) : f.index, n = half ? Math.ceil(f.n / 2) : f.n;
    return playLevel(choosePlay(seed, locked ? 0 : Math.floor(rel / (menu === "soft" || menu === "spare" ? 32 : 16)), menu, part === "lead"), i, n, rel, seed + this.phraseNo) * (part === "lead" ? 1 : 0.85);
  }

  /** does this light take part in the step? In a mirrored show both sides do the same */
  private on(seed: number, f: Rig["fixtures"][number], e: number, step: number, dark: number, mir: boolean): boolean {
    // a couple of LED bars are many lights: pieces of each bar
    const cut = f.role === "pixels" && f.n < 6 ? Math.min(f.n < 3 ? 6 : 4, f.e1 - f.e0) : 1;
    const row = f.n * cut, at = f.index * cut + Math.floor(((e - f.e0) / (f.e1 - f.e0)) * cut);
    // half of a handful is nothing to play with: the positions stay mirrored and the light is free
    const half = mir && (row >= 6 || this.symmetric);
    const n = half ? Math.ceil(row / 2) : row, i = half ? Math.min(at, row - 1 - at) : at;
    const key = (seed | 0) * 64 + Math.min(63, n);
    let fig = this.figs.get(key);
    if (!fig) {
      if (this.figs.size > 64) this.figs.clear();
      this.figs.set(key, fig = chooseFigure(seed, n, dark));
    }
    return lit(fig, i, n, step, seed);
  }

  private dim(pat: DimPattern, i: number, k: number, beat: number, rate: number, duty: number, a: Analyzer, seed: number, mirror: boolean): number {
    const { rig } = this;
    const step = beat * rate;
    const u = mirror ? Math.abs(rig.nx[i]) : rig.u[i];
    const n = rig.fixtures[k].n;
    const tail = (x: number): number => (x < 0 || x > duty ? 0 : (1 - x / duty) ** 1.4);
    switch (pat) {
      case "solid": return 0.9;
      case "breathe": return 0.25 + 0.75 * (0.5 - 0.5 * Math.cos(TAU * (step + rig.fixtures[k].u * 0.35)));
      case "pulse": return Math.max(tail(fract(step)), a.hits[0] * 0.85 * (1 - this.quiet));
      case "chase": return tail(fract(step / Math.min(4, Math.max(2, n / 2)) - u));
      case "center": return tail(fract(step / 2 - Math.abs(rig.nx[i]) * 0.9));
      case "alternate": return ((rig.fixtures[k].index + Math.floor(step)) & 1) === 0 ? 0.35 + 0.65 * tail(fract(step)) : 0;
      case "sparkle":
        // calm: stars that come and go, each at its own pace
        if (this.quiet > 0.5) return Math.max(0, Math.sin(TAU * (beat * (0.02 + 0.03 * hash(seed + i * 61)) + hash(seed + i * 389)))) ** 3;
        // it looks random, but it says the same every two bars
        return hash(seed + i * 389 + (((Math.floor(step * 2) % Math.max(1, Math.round(16 * rate))) + 16) % 64) * 7121) > 0.72 ? 1 - 0.7 * fract(step * 2) : 0;
      case "spectrum": { const b = this.soft[Math.min(23, Math.floor(u * 23.99))]; return b * b * 1.5; }
      case "plane": {
        const t1 = hash(seed) * TAU + beat * 0.03, t2 = hash(seed + 1) * 1.2 - 0.6;
        const d = rig.nx[i] * Math.cos(t1) * Math.cos(t2) + rig.ny[i] * Math.sin(t2) + rig.nz[i] * Math.sin(t1) * Math.cos(t2);
        return tail(fract(step / 2 - d * 0.55));
      }
      case "sphere": {
        const o = beat * 0.11 + hash(seed) * TAU;
        const d = Math.hypot(rig.nx[i] - Math.cos(o) * 0.7, rig.ny[i] - Math.sin(o * 1.3) * 0.7, rig.nz[i] - Math.sin(o) * 0.7);
        return tail(fract(step / 2 - d * 0.6));
      }
      default: return smooth(-0.15, 0.55, this.netB[i]);
    }
  }

  private roleGain(role: RoleId, d: Director, p: AutoParams, lead: number): number {
    const sec = d.play, e = d.energy;
    const calm = sec === "calm" || sec === "break" || sec === "silence";
    const main = lead < 0.34 ? "heads" : lead < 0.67 ? "wash" : "pixels";
    switch (role) {
      case "heads": return main === role ? 1 : calm ? 0.65 : 0.9;
      case "wash": return (main === role ? 1 : 0.7) * (1.15 - 0.4 * p.focus);
      case "pixels": return main === role ? 1 : calm ? 0.5 : 0.8;
      case "screens": return 0.35 + 0.65 * e;
      default: return 0;
    }
  }

  private paletteAt(q: number, varK: number): void {
    const n = this.palN, x = fract(q) * n, i = Math.floor(x) % n, j = (i + 1) % n;
    // hold each colour, short blend between neighbours: clean colours instead of mud
    const k = smooth(0.6, 1, x - Math.floor(x));
    for (let c = 0; c < 3; c++) {
      const v = lerp(this.pal[i * 3 + c], this.pal[j * 3 + c], k);
      this.col[c] = lerp(this.pal[c], v, varK);
    }
  }

  /**
   * One frame. `beat` is the predicted beat position of the sound that is leaving the speakers now, `barOffset`
   * the first beat of the bar, `mix` the fade of the whole layer.
   */
  render(out: Float32Array, now: number, dt: number, beat: number, barOffset: number, d: Director, a: Analyzer, mix: number): void {
    const { rig, level, target, rgb } = this;
    const p = d.params, s = d.scene;
    if (!s) return;
    const mir = isMirror(s.seed, p.symmetry), turned = mir !== this.mirror;
    this.mirror = mir;
    this.symmetric = p.symmetry > 0.95;
    if (this.sceneNo !== d.sceneNo) this.newScene(d, p);
    else if (turned) this.ranks(s.seed, p);
    if (this.palRef !== d.colors) this.setPalette(d.colors);
    const n = rig.count, fx = rig.fixtures;
    const h = p.inhuman, E = d.energy, sec = d.play;
    // in calm music everything is slow and soft, even in the most precise and inhuman show
    const quiet = d.blackout ? 0 : d.quiet * (1 - clamp01(d.hit * 2)), sync = lerp(p.sync, Math.min(p.sync, 0.22), quiet);
    this.quiet = quiet;
    for (let i = 0; i < 24; i++) this.soft[i] += (a.bands[i] - this.soft[i]) * lerp(1, Math.min(1, dt / 0.8), Math.sqrt(quiet));
    const rel = beat - barOffset;
    const calm = sec === "calm" || sec === "break" || sec === "silence";
    const bps = a.bpm / 60;
    if (!d.locked) { this.take = Math.floor(rel / 4); this.phraseNo = Math.floor(rel / 32); this.riffTurn = Math.max(0, Math.floor((Math.floor(rel / RIFF) - Math.round((d.riffBeat - barOffset) / RIFF)) / 4)); }
    else if (d.riff && this.sceneNo !== d.sceneNo) this.riffTurn = 0;

    // ---- time bases
    const fadeS = lerp(6, calm ? 1.2 : 0.12, Math.sqrt(p.sync));
    this.fade = Math.min(1, this.fade + dt / fadeS);
    if (sec === "drop" && d.hit > 0.7 && sync > 0.4) this.fade = 1;
    let rate = s.rate;
    if (sec === "build") rate = d.climb > 0.25 ? Math.max(rate, d.rollRate) : rate * (Math.max(d.ear[0], d.rise * 1.1) > 0.82 ? 4 : Math.max(d.ear[0], d.rise * 1.1) > 0.62 ? 2 : 1); // as fast as the roll
    // relaxed shows move with the bars, not with the hits
    if (p.sync < 0.5) rate *= p.sync < 0.25 ? 0.25 : 0.5;
    rate = Math.min(rate, quiet > 0.4 ? 0.25 : lerp(2, 8, h)); // in one step: patterns count from the start of the song
    const spd = (0.25 + 1.5 * p.speed) * lerp(1, 0.35, quiet);
    const rage = d.rage * smooth(0.25, 0.6, p.sync) * p.intensity;
    this.motion += (dt * bps * spd * (0.6 + 0.8 * E) * (1 - d.hold) * (1 + 1.3 * rage)) / Math.max(s.cycle, 32 * quiet);

    // ---- neural pattern: evaluated on every light with its position and the state of the music
    const neural = s.dim === "neural" || s.dim2 === "neural", nHue = s.color === "neural";
    this.netTime += dt * bps * (0.05 + 0.1 * E) * (0.5 + p.speed) * lerp(1, 0.4, quiet);
    if (this.morphIn > 0) { this.morphIn = Math.max(0.001, this.morphIn - dt); this.pn.morph(Math.min(1, dt * 0.5)); }
    if (!d.locked && p.repeat < 0.5 && h > 0.3 && Math.floor(beat / 32) !== Math.floor((beat - dt * bps) / 32)) this.pn.target((s.seed + Math.floor(beat)) | 0);
    if (neural || nHue) {
      const x = this.pn.in;
      x[3] = Math.sin(this.netTime * TAU * 0.31); x[4] = Math.cos(this.netTime * TAU * 0.23);
      const live = 1 - quiet;
      x[5] = (a.groups[0] * 1.2 - 0.6 + a.hits[0] * 0.5) * live; x[6] = (a.groups[2] * 1.2 - 0.6) * live; x[7] = (a.groups[4] * 1.2 - 0.6) * live;
      x[8] = Math.sin(TAU * rel * 0.25 * Math.min(1, p.sync * 1.5)) * live;
      for (let i = 0; i < n; i++) {
        x[0] = mir ? Math.abs(rig.nx[i]) * 1.6 - 0.8 : rig.nx[i] * 1.2; x[1] = rig.ny[i]; x[2] = rig.nz[i];
        this.pn.run();
        this.netB[i] = this.pn.out[0]; this.netH[i] = this.pn.out[1];
      }
    }

    let voices = 0;
    for (const f of fx) if (p.roles[f.role] && (f.role === "heads" || f.role === "wash" || f.role === "pixels")) voices += f.role === "pixels" ? Math.min(4, f.e1 - f.e0) : 1;
    if (voices !== this.compactN) { this.compactN = voices; this.compact = compactness(voices); }
    d.lights = voices; d.compact = this.compact;
    const small = this.compact;
    this.few(d, p, beat, quiet);
    this.claps(d, p, quiet);
    const alone = this.soloOn;
    this.oneIdea = p.inhuman <= CLEAR;
    this.chooseLook(d, p, rel, barOffset, quiet, small, alone);
    const cue: Look | null = this.look ? LOOKS[this.look] : null, tm = this.teams;
    // beams that blink stand still, and take a new place on the first beat of a phrase; beams that travel stay lit
    const steady = s.dim === "solid" || s.dim === "breathe", still = this.oneIdea && rage < 0.3 && quiet < 0.4 && !alone && !steady;
    this.pose = still ? hash(s.seed + Math.floor(rel / (sec === "drop" ? 4 : sec === "build" ? 8 : 16)) * 31) : this.motion;
    const melt = !alone && d.melt && d.hit < 0.35 && !d.blackout && d.hold < 0.3 ? d.melt : null;
    if (melt) this.meltPlan(d);
    // enters and leaves without a jump
    this.meltMix = melt ? Math.min(1, this.meltMix + dt / 1.5) : d.play === "drop" || d.blackout ? 0 : Math.max(0, this.meltMix - dt / 1.5);
    const wheel = melt ? (beat - melt.beat) / (melt.turn * melt.groups) : 0;
    const live = (sec === "groove" || sec === "drop" || sec === "build") && quiet < 0.4, black = live ? smooth(0.14, 0.26, p.darkness) * smooth(0.2, 0.6, p.contrast) : 0;
    this.riffOn = d.riff !== null && !alone && d.hit < 0.35 && !d.blackout && d.hold < 0.3;
    if (this.riffOn) {
      const r = d.riff!, t = ((rel % RIFF) + RIFF) % RIFF, div = a.bpm > 156 ? 2 : 4;
      this.voice = speak(r, t, div);
      const now = cellAt(r, t);
      this.riffAll = this.voice.all && this.voice.kind !== "swell";
      // the beams travel to the next pose in the dark, or while the last hit dies
      const next = this.voice.level < 0.18 ? cellAt(r, Math.min(RIFF - 0.01, t + 0.5)) : now;
      this.riffPose = quiet > 0.4 ? this.motion : hash(r.seed + (next % 2) * 37 + this.riffTurn * 7) + (r.cells[next].kind === "swell" ? t * 0.03 : 0);
    }
    const riffing = this.riffOn;
    const key = alone ? "few" + d.fewSeed : melt ? "melt" : riffing ? "riff" : this.look ? this.look + (this.bend ? "+" : "") : "scene" + d.sceneNo;
    if (key !== this.relayKey) { this.relayKey = key; this.relayT = 0.25; }
    // (a locked scene does not move on)
    this.early = !d.locked && !alone && !melt && !riffing && this.look !== null && (this.nextLook !== this.look || this.nextBend !== this.bend) && d.hit < 0.35 && d.hold < 0.1 && fract(rel / 4) >= 0.75;
    this.impact = d.play === "drop" && d.rage > 0.3 && rel - (d.sectionBeat - barOffset) < 2.9;
    this.covers = fx.some((f) => (f.role === "wash" || f.role === "pixels") && p.roles[f.role]);
    const holdOn = alone || d.blackout || d.clapping || d.hold > 0.3 ? 0 : this.coverWant;
    this.cover += (holdOn - this.cover) * Math.min(1, dt / lerp(holdOn > this.cover ? 0.04 : 0.12, 0.5, quiet));
    // while the heads flow or repeat their sentence, the PARs may have their own say
    const parsFree = this.oneIdea && this.part.wash !== undefined && p.sync >= 0.3 && ((melt !== null && hash(melt.seed + 77) < 0.6) || (riffing && this.riffTurn % 2 === 1));
    // the rhythm stays and the figure changes: the same one for three sentences, another to close the phrase
    const line = Math.floor(rel / RIFF) - (riffing ? Math.round((d.riffBeat - barOffset) / RIFF) : 0), last = !d.locked && ((line % 4) + 4) % 4 === 3;
    const figSeed = riffing ? d.riff!.seed + this.riffTurn * 101 + (last ? 53 : 0) + this.voice.kind.length * 7 + (quiet > 0.4 ? 0 : (this.take & 1) * 1009) : s.seed + this.phraseNo * 101 + (last ? 53 : 0) + (quiet > 0.4 ? 0 : (this.take & 3) * 1009);
    const stepped = this.oneIdea && !riffing && quiet < 0.5 && (s.dim === "pulse" || s.dim === "alternate" || s.dim === "chase" || s.dim === "center" || s.dim === "sparkle" || (small > 0.7 && s.dim !== "solid" && s.dim !== "breathe"));
    const stepAt = rel * Math.min(rate, 2) * (s.dim === "chase" || s.dim === "center" ? 2 : 1), stepNo = Math.floor(stepAt);
    // small rigs: a new picture with each part of the sentence, or with each bar
    this.picWant = -1;
    if (small > 0.4 && this.oneIdea && quiet < 0.5 && !alone && !melt && (riffing || still)) {
      const seed = riffing ? d.riff!.seed + this.riffTurn * 7 : s.seed + this.phraseNo * 31;
      if (seed !== this.picsSeed) { this.picsSeed = seed; this.pics = pictures(seed); }
      const at = riffing ? cellAt(d.riff!, Math.min(RIFF - 0.01, (((rel % RIFF) + RIFF) % RIFF) + (this.voice.level < 0.18 ? 0.5 : 0))) : Math.floor(rel / (sec === "drop" ? 2 : 4));
      this.picWant = this.pics[((at % 4) + 4) % 4];
    }
    // few beams must be seen moving, whatever the scene is
    if (alone) this.motion += (dt * bps * (0.5 + 0.7 * p.speed)) / lerp(12, 28, quiet);

    // ---- darkness: a control loop moves the cut until the measured darkness matches the request
    const calmDark = sec === "drop" ? -0.22 : sec === "break" || sec === "calm" ? 0.12 : 0;
    // what the moments with few lights left dark is given back in the others
    const debt = p.few > 0 ? Math.max(0, d.dark - p.darkness - 0.03) * 0.8 : 0;
    // a build-up starts small and grows; the drop opens everything
    const grow = sec === "build" ? (0.22 * (1 - smooth(0.4, 0.95, Math.max(d.ear[0], d.climb, d.rise))) - 0.06) * p.contrast : -0.35 * rage;
    // one light of four that is off is already a lot of darkness
    const want = (1 - 0.6 * small) * clamp01(p.darkness + (calmDark + grow) * (p.darkness > 0.03 ? 1 : 0) * (sec === "build" || rage > 0 ? 1 : p.contrast) - debt);
    const err = want - (1 - this.lit);
    // too dark: first open more lights, then widen the pulses and leave a base light; too bright: the other way round
    // (a moment with few lights is dark on purpose: the loop waits)
    if (!d.blackout && !alone && !riffing && !melt) {
      if (err > 0 && this.fill > 0) this.fill = Math.max(0, this.fill - err * dt * 0.5);
      else if (err < 0 && this.cut <= 0) this.fill = Math.min(1, this.fill - err * dt * 0.3);
      else this.cut = Math.max(0, Math.min(0.94, this.cut + err * dt * 0.35));
    }
    this.cast(s.lead, sec === "drop" || small > 0.4 || (live && d.heat > 0.4), p.darkness + calmDark * p.contrast, p);
    const duty = lerp(s.duty, 1, this.fill * 0.7);
    const sharp = 1 + p.contrast * 1.6 * (calm ? 0.4 : 1);
    const pulseK = p.contrast * sync * clamp01(d.ear[5] * 1.2) * (1 - quiet) * 0.75;
    const punch = 1 - pulseK + pulseK * Math.max(a.hits[0], (1 - fract(beat)) ** (sec === "drop" ? 1.2 : 2) * (a.confidence > 0.3 ? (sec === "drop" ? 1 : 0.8) : 0));
    // the rhythm is played with all the light there is: what makes it strong is the black around it
    const master = p.brightness * (live ? 0.75 + 0.25 * E : 0.45 + 0.55 * E) * (d.blackout ? 0 : 1);
    // strobes: flashes on the grid, never faster than the limit
    let sub = 4;
    while (sub > 0.25 && sub * bps > p.flashLimit) sub /= 2;
    const strobeOn = p.strobe > 0.02 && sync > 0.25 && ((sec === "drop" && fract(rel / 32) > 1 - 0.3 * p.strobe) || (sec === "drop" && (d.hit > 1 - 0.75 * p.strobe || d.rage > 1 - 0.3 * p.strobe)) || (sec === "build" && d.ear[0] > 1 - 0.3 * p.strobe));
    const flash = strobeOn && fract(beat * sub) * (60 / a.bpm / sub) < 0.055 ? 1 : 0;
    const blind = p.blinder * (0.35 + 0.65 * p.focus) * 1.5 * Math.max(d.hit > 0.12 ? d.hit : 0, sec === "drop" && rel >= 0 && fract(rel / 32) < 0.02 ? 0.8 : 0, d.rage > 0.5 && fract(rel / 4) < 0.12 ? 0.75 * d.rage : 0) * clamp01(sync * 2);
    const single = p.colorVar < 0.15;
    const palIsWhite = Math.min(this.pal[0], this.pal[1], this.pal[2]) > 0.55;

    // ---- ambient light: a steady base under the show, on the lights that fill the room. A slow loop moves it until
    // their mean level is the requested one. Bright rooms keep it even in the blackout before a drop.
    // with a rhythm going, a dim veil would hide every black: a low room light waits for the calm parts
    const veil = black * (1 - smooth(0.25, 0.5, p.ambient)), keep = d.blackout ? smooth(0.5, 0.9, p.ambient) : 1 - veil;
    this.ambGate += (keep - this.ambGate) * Math.min(1, dt / 0.06);
    const roomWant = p.ambient * p.brightness;
    if (!d.blackout && veil < 0.3) this.amb = roomWant < 0.005 ? Math.max(0, this.amb - dt * 0.3) : Math.max(0, Math.min(p.brightness, this.amb + (roomWant - this.room) * dt * 0.35));
    const floorA = this.amb * this.ambGate, floorB = floorA * 0.6 * smooth(0.6, 1, p.ambient);
    const roomTurn = d.blackout ? 0 : 1 - smooth(0.45, 0.8, p.ambient);
    const floorOf = (f: Rig["fixtures"][number]): number => {
      if (!p.roles[f.role] || f.role === "strobes" || f.role === "blinders" || f.role === "lasers" || f.role === "screens" || f.role === "smoke") return 0;
      if (single && !f.hasColor && !palIsWhite) return 0;
      // the light of the room goes round instead of standing still: the same mean, and each PAR has its silence
      // (in a rhythm it only hints: the show itself lights the room)
      if (f.role === "wash" && !f.movable && f.n > 1) return Math.min(p.brightness, Math.min(floorA, lerp(1, roomWant * 1.6, roomTurn)) * (1 - 0.75 * roomTurn * (1 - quiet)) * lerp(1, Math.PI * Math.max(0, Math.cos(TAU * (rel / (quiet > 0.4 ? 32 : 16) - f.index / f.n))), roomTurn));
      return f.filler ? floorA : alone ? floorB * 0.3 : floorB;
    };

    // ---- strobes with the lights that are not strobe lamps
    if (this.snap.length !== n) { this.snap = new Uint8Array(n); this.tint = new Uint8Array(n); }
    this.snap.fill(0);
    this.tint.fill(0);
    const has = (r: RoleId): boolean => p.roles[r] && fx.some((f) => f.role === r);
    const climb = Math.max(d.ear[0] * 0.9, d.climb, d.rise);
    const burst = live && !d.blackout && d.hold < 0.2 && (!alone || (sec === "build" && climb > 0.5)) && !d.clapping && sync > 0.25 && (sec !== "groove" || !melt)
      ? burstOf({ section: sec, beat: rel, from: Math.round((d.sectionBeat - barOffset) / 4) * 4, up: climb, heat: d.heat, strobe: p.strobe, lights: voices, wash: has("wash"), pixels: has("pixels"), heads: has("heads"), seed: s.seed }) : null;
    const big = voices >= 32 && cue && live && (sec === "drop" || sec === "groove") && (this.take & 3) >= 2 && d.hit < 0.35, midZ = (rig.fixtures.reduce((q, f) => q + f.z, 0)) / Math.max(1, fx.length);

    let mean = 0;
    for (let i = 0; i < n; i++) {
      const k = rig.owner[i], f = fx[k];
      let v = 0;
      if (p.roles[f.role]) {
        if (f.role === "strobes") v = flash * p.brightness * (d.blackout ? 0 : 1);
        else if (f.role === "blinders") v = clamp01(blind) * p.brightness * (d.blackout ? 0 : 1);
        else if (f.role === "lasers") v = this.laser(fx[mir ? f.twin : k], d, p, s.seed, rel) * p.brightness * (d.blackout ? 0 : 1);
        else if (alone) v = this.solo[k] * p.brightness * (0.75 + 0.25 * E) * (d.blackout ? 0 : 1) * (1 - 0.35 * pulseK * (1 - Math.max(a.hits[0], (1 - fract(beat)) ** 2)));
        else if (parsFree && f.role === "wash" && !f.movable && this.part.wash !== "lead") v = this.par(f, "answer", quiet > 0.4 ? "soft" : sec === "drop" ? "drop" : sec === "build" ? "build" : "groove", s.seed + 17, rel, d.locked, mir) * master;
        else if (riffing && f.role !== "screens") {
          // one family asks, everybody answers; after four times the rest join in
          const part = this.part[f.role], on = this.voice.all || this.on(figSeed, f, i, this.voice.step, p.darkness * (1 - 0.5 * small), mir);
          // the ones that join in fill the places that the leader leaves
          const gain = this.riffAll ? 1 : part === "lead" ? (on ? 1 : 0) : part === "off" ? 0 : (this.riffTurn > 0 || small > 0.4 || (live && d.heat > 0.45 && part === "answer")) && (this.voice.all || !on) ? 0.8 : 0.12 * (1 - black);
          v = Math.max(this.voice.level * gain, 0.22 * smooth(0.4, 0.05, p.darkness) * (1 - black)) * p.brightness * (0.7 + 0.3 * E);
        }
        else if (melt && f.role !== "screens") {
          // a wide hill that goes round: neighbours cross at half light, so nothing blinks and nothing jumps
          const x = Math.abs(fract(wheel - this.meltAt[k] - (small > 0.7 && f.role === "pixels" ? (i - f.e0) / (f.e1 - f.e0) / f.n : 0) + 0.5) - 0.5) * melt.groups;
          v = (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, x))) * p.brightness * (0.75 + 0.25 * E);
        }
        else if (f.role === "screens") v = this.roleGain(f.role, d, p, s.lead) * (d.blackout ? 0 : 1) * p.brightness;
        else if (cue && tm.of[k] >= 0) {
          const kj = mir ? f.twin : k, job = cue.jobs[tm.of[kj]], solid = calm || quiet > 0.4;
          // LED bars are rows of points: every one has its own place
          const parPlay = f.role === "wash" && !solid && !(sec === "drop" && (this.look === "bang" || this.look === "nova" || this.look === "quake")) && this.look !== "forge";
          const u = f.role === "pixels" ? rig.u[mir ? rig.twin[i] : i] : tm.u[kj], turn = !solid && (this.take & 1) === 1, side = mir ? Math.abs(u * 2 - 1) : u, q = turn ? 1 - side : side, m = mir ? Math.ceil(tm.n[kj] / 2) : tm.n[kj], at0 = mir ? Math.min(tm.at[kj], tm.n[kj] - 1 - tm.at[kj]) : tm.at[kj];
          const at = turn ? m - 1 - at0 : at0, impact = sec === "drop" && (this.look === "bang" || this.look === "nova" || this.look === "quake"), layers = this.look === "forge" && !solid;
          // from the second drop on, who was silent answers between the beats
          const kind = job[0] === "none" && sec === "drop" && d.drops > 1 && p.darkness < 0.5 ? "offbeat" : solid || impact ? job[0] : lightIn(job[0], this.take);
          if (parPlay) {
            // PARs do not move: their part is who is on. Always a figure of their own, never the whole row at once
            const half = mir && f.n > 5, i0 = half ? Math.min(f.index, f.n - 1 - f.index) : f.index, np = half ? Math.ceil(f.n / 2) : f.n, ip = turn ? np - 1 - i0 : i0;
            const play = choosePlay(s.seed + 29, d.locked ? 0 : Math.floor(rel / 16), sec === "build" ? "build" : sec === "drop" ? "drop" : "groove", job[0] !== "none" || sec === "drop");
            v = playLevel(play, ip, np, rel, s.seed + this.phraseNo) * (job[0] === "none" ? 0.8 : 1);
            this.tint[i] = playTint(play, ip, np, rel);
          } else
          v = lightOf(kind, layers ? rel - this.lookFrom : rel, q, at, m, this.height, s.seed + (solid ? 0 : (this.take & 3) * 131));
          // who speaks in a rhythm marks the beat together, whatever its figure: strongly on 1 and 3 in a drop
          if (!parPlay && kind !== "none" && !solid && !layers && (sec === "drop" || sec === "groove")) v = Math.max(v, (sec === "drop" ? ((Math.floor(rel) & 1) === 0 ? 0.95 : 0.65) : 0.4) * (1 - fract(rel)) ** 1.6);
          // the darkness asked for: the tails get shorter, or a base light stays
          // (a build-up opens as it climbs)
          const dim = this.cut * (sec === "build" ? 1 - 0.85 * this.height * smooth(0.75, 0.55, p.darkness) : 1), c = solid ? 0 : dim * 0.9;
          v = Math.max(c > 0 ? Math.max(0, (v - c) / (1 - c)) : v, (kind === "none" ? this.fill * 0.35 : this.fill * 0.5 * (1 - black)) * (f.role === "wash" && !solid ? smooth(0.16, 0.05, p.darkness) : 1)) * master;
          // a very dark show also leaves lights out
          if (!solid && !parPlay && dim > 0.5) v *= smooth((dim - 0.5) * 1.3 - 0.05, (dim - 0.5) * 1.3 + 0.05, this.rank[kj]);
          if (big && !burst && f.role !== "wash") v *= zoneOf(s.seed + (this.take >> 2) * 17, mir, f.u, f.z - midZ, rel) ? 1 : 0.1;
          if (d.hold > 0 && p.darkness > 0.03) v *= 1 - d.hold * smooth(0.7, 0.5, this.rank[kj]);
          if (d.slam > 0 && live && !d.blackout) v = Math.max(v, d.slam * p.brightness * smooth(0.2, 0.6, p.contrast) * (f.role !== "wash" || f.n < 2 || rel - (d.sectionBeat - barOffset) < 4 || ((Math.min(f.index, mir ? f.n - 1 - f.index : f.index) + Math.floor(rel)) & 1) === 0 ? 1 : 0));
          if (d.hit > 0.35 && sync > 0.4 && !d.blackout) v = Math.max(v, (d.hit - 0.35) * 1.4 * p.brightness * p.contrast * lerp(1, 0.3 + 0.7 * punch, black));
        }
        else {
          const part = this.oneIdea ? this.part[f.role] ?? "off" : null;
          // PARs that stay on say nothing: while others lead they play their own part, and when they lead they never freeze
          const par = part !== null && f.role === "wash" && !f.movable && rage < 0.3 && d.hit < 0.35, slow = quiet > 0.4 || p.sync < 0.3;
          // (when they lead, four bars of the figure of the scene and four of their own)
          if (par && (part !== "lead" || (!slow && (!stepped || (Math.floor(rel / 16) & 1) === 1)))) {
            v = this.par(f, part!, slow || calm ? "soft" : part === "off" ? "spare" : sec === "build" ? "build" : sec === "drop" ? "drop" : "groove", s.seed, rel, d.locked, mir) * master * (1 - d.hold);
          } else if (part === "bed" || (part === "off" && rage < 0.05 && d.hit < 0.35)) v = part === "bed" ? (0.16 + 0.34 * this.fill) * master * (1 - d.hold) * (1 - black) : 0;
          else if (stepped && part !== "off") {
            // steps: a figure on the grid, and everybody together on the one of the pulsing scenes
            const on = (s.dim === "pulse" && ((stepNo % 8) + 8) % 8 === 0) || this.on(figSeed, f, i, stepNo, p.darkness * (1 - 0.5 * small), mir) === (part === "lead");
            const len = lerp(duty, 0.2, this.cut), x = fract(stepAt);
            v = Math.max(on && x < Math.max(0.2, len) ? (1 - 0.55 * p.contrast * (x / Math.max(0.2, len))) : 0, this.fill * 0.35 * (1 - black)) * (part === "lead" ? 1 : 0.7) * master;
          } else {
            const pat = part ? s.dim : (f.role === "heads") === s.lead < 0.5 ? s.dim : s.dim2;
            const j = mir ? rig.twin[i] : i, kj = rig.owner[j];
            // the answer comes between the hits of the leader
            v = this.dim(pat, j, kj, part === "answer" ? rel + 0.5 / rate : rel, rate, duty, a, s.seed, mir);
            v = Math.max((v < 0 ? 0 : v > 1 ? 1 : v) ** sharp, this.fill * 0.4 * (1 - black));
            v *= smooth(this.cut - 0.04, this.cut + 0.04, this.rank[kj]) * (part ? (part === "off" ? 0 : 1) : this.roleGain(f.role, d, p, s.lead)) * (part && !steady ? 1 : punch) * master;
          }
          // right before the drop only a few are left
          if (d.hold > 0 && p.darkness > 0.03) v *= 1 - d.hold * smooth(0.7, 0.5, this.rank[mir ? rig.owner[rig.twin[i]] : k]);
          // the explosion: nothing hides, everything beats
          if (rage > 0.05 && !d.blackout) v = Math.max(v, Math.min(1, rage * 1.5) * (lerp(0.25, 0.08, black) + lerp(0.75, 0.92, black) * punch) * p.brightness * (this.on(s.seed + Math.floor(rel / 4) * 211, f, i, Math.floor(rel * 2), 0.2, mir) ? 1 : f.role === "wash" && !f.movable && this.oneIdea ? 0 : 0.3 * (1 - 0.7 * black)));
          if (rage > 0.05 && d.hit < 0.35 && this.oneIdea && f.role === "wash" && !f.movable && !this.on(s.seed + Math.floor(rel / 4) * 211, f, i, Math.floor(rel * 2), 0.2, mir)) v = 0;
          if (d.slam > 0 && live && !d.blackout) v = Math.max(v, d.slam * p.brightness * smooth(0.2, 0.6, p.contrast) * (f.role !== "wash" || f.n < 2 || rel - (d.sectionBeat - barOffset) < 4 || ((Math.min(f.index, mir ? f.n - 1 - f.index : f.index) + Math.floor(rel)) & 1) === 0 ? 1 : 0));
          if (d.hit > 0.35 && sync > 0.4 && !d.blackout) v = Math.max(v, (d.hit - 0.35) * 1.4 * p.brightness * p.contrast * lerp(1, 0.3 + 0.7 * punch, black));
        }
        // a one-colour show has no place for lamps that can only be white
        if (single && !f.hasColor && !palIsWhite && f.role !== "screens") v = 0;
      }
      if (this.fade < 1) v = lerp(this.snapL[i], v, smooth(0, 1, this.fade));
      // claps alone: everybody else steps aside
      if (this.oneIdea && d.clapping && d.hit < 0.35 && f.role !== "screens") v *= 0.1;
      if (this.clapOn && this.clapK[k] > 0 && !(single && !f.hasColor && !palIsWhite)) v = Math.max(v, this.clapV * p.brightness);
      // the heads are on their way: the washes beat and the bars run in their place
      if (this.cover > 0.02 && (f.role === "wash" || f.role === "pixels") && p.roles[f.role]) {
        const q = f.role === "pixels" ? rig.u[mir ? rig.twin[i] : i] : f.u;
        const w = quiet > 0.4 || p.sync < 0.3 ? 0.45 : f.role === "pixels" ? lightOf("race", rel, mir ? Math.abs(q * 2 - 1) : q, 0, 1, 0, 0) : (1 - fract(rel * (sec === "drop" ? 2 : 1))) ** 1.2 * (f.n < 4 || ((Math.min(f.index, mir ? f.n - 1 - f.index : f.index) + Math.floor(rel * (sec === "drop" ? 2 : 1))) & 1) === 0 ? 1 : 0);
        if (!(single && !f.hasColor && !palIsWhite)) v = Math.max(v, this.cover * w * master);
      }
      if (burst && p.roles[f.role] && f.role !== "blinders" && f.role !== "lasers" && f.role !== "screens" && f.role !== "smoke" && !(single && !f.hasColor && !palIsWhite)) {
        const bar = f.role === "pixels", join = f.role === "strobes" || (f.role === "wash" && burst.wash) || (bar && burst.pixels) || (f.role === "heads" && burst.heads);
        if (join) {
          // in a mirrored show twins flash together
          const twin = mir && (f.n >= 6 || this.symmetric), e = twin ? Math.min(i, rig.twin[i]) : i, g = fx[rig.owner[e]], w = g.e1 - g.e0, u = bar ? rig.u[e] : g.u;
          v = flashing(burst, bar ? e - g.e0 + g.index * w : g.index, bar ? f.n * w : f.n, twin ? Math.abs(u * 2 - 1) : u, rel, bps, p.flashLimit) ? p.brightness : 0;
          this.snap[i] = burst.white && p.colorVar > 0.3 ? 2 : 1;
        } else v *= burst.rest;
      }
      target[i] = (v > 1 ? 1 : v) * this.gate[k];
      mean += Math.max(target[i], floorOf(f) * this.gate[k]) * this.weight[i];
    }

    // ---- whole-room flash limiter (photosensitive safety)
    while (this.flashN > 0 && now - this.flashAt[0] > 1) { this.flashAt.copyWithin(0, 1); this.flashN--; }
    const STEP = 0.1;
    let g = 1;
    if (mean < this.lo) this.lo = mean;
    if (!this.rising && mean > this.lo + STEP) {
      if (this.flashN >= Math.floor(p.flashLimit)) g = (this.lo + STEP * 0.95) / mean;
      else {
        this.flashAt[this.flashN++] = now;
        this.rising = true;
        this.hi = mean;
      }
    } else if (this.rising) {
      if (mean > this.hi) this.hi = mean;
      if (mean < this.hi - STEP) { this.rising = false; this.lo = mean; }
    }
    this.flashes = this.flashN;

    // ---- attack / release: from razor sharp to candle-like
    const smoothT = this.meltMix > 0 ? 0.35 : 0;
    const up = 1 - Math.exp(-dt / Math.max(smoothT, lerp(1.4, 0.002, sync ** 0.5))), down = 1 - Math.exp(-dt / Math.max(smoothT, lerp(1.8, 0.03, sync ** 0.6)));
    const clapUp = 1 - Math.exp(-dt / 0.004), clapDown = 1 - Math.exp(-dt / 0.06);
    // (in calm music the colours pass softly)
    const colK = 1 - Math.exp(-dt / lerp(lerp(2.5, 0.02, sync), 0.7, quiet)), swapped = (this.take & 1) === 1 && p.colorRate > 0.02 && p.colorVar > 0.1;
    const travel = (this.motion * s.cycle) / 32, forged = this.look === "forge" && fract((rel - this.lookFrom) / 8) >= 0.5;
    const base = d.colorStep / Math.max(1, this.palN);
    const white = p.colorVar > 0.35 ? clamp01(d.hit * 1.2 - 0.3) * p.colorVar : 0;
    const varK = clamp01(p.colorVar * 2);
    let lit = 0, litN = 0, light = 0, fill = 0, fillN = 0;
    this.fixLevel.fill(0);
    for (let i = 0; i < n; i++) {
      const k = rig.owner[i], f = fx[k];
      const t = target[i] * g;
      const sh = this.shown[i] + (t - this.shown[i]) * (this.snap[i] ? (t > this.shown[i] ? 1 : 1 - Math.exp(-dt / 0.012)) : this.clapOn && this.clapK[k] > 0 ? (t > this.shown[i] ? Math.max(up, clapUp) : Math.max(down, clapDown)) : t > this.shown[i] ? up : down);
      this.shown[i] = sh < 0.002 ? 0 : sh;
      const v = level[i] = Math.max(this.shown[i], floorOf(f)) * this.gate[k];
      if (f.filler && p.roles[f.role]) { fill += v / (f.e1 - f.e0); fillN += 1 / (f.e1 - f.e0); }
      light += v * this.weight[i];
      if (f.role !== "strobes" && f.role !== "blinders" && f.role !== "screens" && f.role !== "lasers") { litN += 1 / (f.e1 - f.e0); if (sh > 0.06) lit += 1 / (f.e1 - f.e0); }
      if (v > this.fixLevel[k]) this.fixLevel[k] = v;
      const j = mir ? rig.twin[i] : i;
      let q = base;
      const pn = this.palN;
      // calm music: two colours at most
      const span = quiet > 0.5 ? Math.min(1, 2 / pn) : 1;
      if (riffing) q += (this.riffAll !== swapped ? 1 : 0) / pn;
      else if (cue && tm.of[k] >= 0) {
        // two colours with a job each; they change places with every bar
        const own = this.slotOf(cue, tm.of[mir ? f.twin : k], swapped), slot = this.tint[i] && own !== 2 ? 1 - own : own;
        q += (slot === 2 ? 0 : slot) / pn;
      }
      else if (this.oneIdea && rage < 0.3) {
        // one colour speaks and another one stays behind; the big moments may split the row in two
        q += (this.part[f.role] !== "lead") !== swapped ? 1 / pn : sec === "drop" && s.color === "alternate" ? (fx[rig.owner[j]].index & 1) / pn : 0;
      }
      else switch (s.color) {
        case "roles": q += (f.role === "heads" ? 0 : f.role === "pixels" ? 2 : 1) / pn; break;
        case "alternate": q += (fx[rig.owner[j]].index & 1) / pn; break;
        case "gradient": q += (mir ? Math.abs(rig.nx[i]) : rig.u[i]) * 0.99 * span; break;
        case "travel": q += (rig.u[j] * 0.7 - travel) * span; break;
        case "neural": q += this.netH[j] * 0.8 + travel * 0.3; break;
        default: break;
      }
      this.paletteAt(q, varK);
      const clapped = this.clapOn && this.clapK[k] > 0;
      // white is saved for the impacts, and for the end of a build-up, that burns out little by little
      const pale = !cue || riffing || tm.of[k] < 0 || p.colorVar < 0.3 ? 0 : this.slotOf(cue, tm.of[mir ? f.twin : k], swapped) === 2 && !forged ? 0.92 : sec === "build" ? 0.6 * smooth(0.6, 1, this.height) : 0;
      if (clapped) for (let c = 0; c < 3; c++) this.col[c] = this.clapC[c];
      for (let c = 0; c < 3; c++) {
        const o = i * 3 + c;
        rgb[o] += (lerp(this.col[c], 1, Math.max(white, clapped ? 0 : pale, this.snap[i] === 2 ? 1 : 0)) - rgb[o]) * (level[i] === 0 || clapped || this.snap[i] ? 1 : colK);
      }
    }
    this.light = light;
    if (fillN > 0) this.room += (fill / fillN - this.room) * Math.min(1, dt / 2);
    if (litN > 0) this.lit += (lit / litN - this.lit) * Math.min(1, dt * 2.5);

    // ---- write
    for (let i = 0; i < n; i++) {
      const o = rig.elem[i] * L_STRIDE, k = rig.owner[i], f = fx[k];
      if (!p.roles[f.role] && mix < 1) continue;
      out[o + A.Dimmer] = Math.max(0, level[i] * mix);
      if (f.role !== "screens") {
        out[o + A.ColorR] = rgb[i * 3]; out[o + A.ColorG] = rgb[i * 3 + 1]; out[o + A.ColorB] = rgb[i * 3 + 2];
      }
    }
    this.beatS = 1 / bps;
    this.beatPos = rel;
    this.aim(out, dt, d, p, mix);
    this.entering = false;
    this.lasers(out, d, p, rel);
    this.smoke(out, now, d, p, mix);
  }

  /** colour of a team: in every other bar the two teams of heads exchange theirs, and the rest take the other one */
  private slotOf(cue: Look, team: number, swapped: boolean): 0 | 1 | 2 {
    const own = cue.jobs[team][3], a = cue.jobs[0][3], b = cue.jobs[1][3];
    if (!swapped) return own;
    return team < 2 && a !== b ? (team === 0 ? b : a) : own === 2 ? 2 : own === 0 ? 1 : 0;
  }

  /** opens the book: which sequence this part plays, and which of its looks this bar */
  private chooseLook(d: Director, p: AutoParams, rel: number, barOffset: number, quiet: number, small: number, alone: boolean): void {
    if (!this.oneIdea || small > 0.4 || p.sync < 0.3 || alone || !d.scene) { this.look = this.nextLook = null; this.lookBar = NaN; return; }
    const s = d.sceneSection(), bar = Math.floor(rel / 4), from = Math.round((d.sectionBeat - barOffset) / 4), key = s + d.sceneNo + (d.section === s ? from : "");
    const up = heightOf(Math.max(d.ear[0] * 0.9, d.climb, d.rise), bar - from);
    if (key !== this.lookOf) { this.lookStep = 0; this.height = 0; }
    // a build-up never goes back
    if (!d.locked) this.height = Math.max(this.height, up * (1 - quiet));
    if (key === this.lookOf && (bar === this.lookBar || d.locked) && this.look) return;
    this.lookOf = key;
    this.lookBar = bar;
    this.lookFrom = from * 4;
    this.lookStep = Math.max(this.lookStep, stepOf(this.height, bar - from));
    const story = BOOK[s][storyOf({ ...d.scene, section: s })];
    this.look = chapterOf(s, story, bar - from, this.lookStep);
    this.nextLook = chapterOf(s, story, bar - from + 1, this.lookStep);
    const long = (n: number): boolean => s === "groove" && quiet < 0.4 && (((n >> 2) & 1) === 1);
    this.bend = long(bar - from); this.nextBend = long(bar - from + 1);
  }

  /** level of a laser: the special effect of the show, so it is saved for the moments that deserve it */
  private laser(f: Rig["fixtures"][number], d: Director, p: AutoParams, seed: number, rel: number): number {
    const sec = d.play, E = d.energy, phrase = this.phraseNo, q = fract(rel / 32);
    const tail = (x: number): number => (1 - fract(x)) ** 1.5;
    if (sec === "drop") {
      // a new way of playing every 8 bars
      const way = p.sync < 0.3 ? 0 : Math.floor(hash(seed + phrase * 31) * 4);
      const on = way === 1 ? 0.25 + 0.75 * tail(rel) : way === 2 ? (((f.index + Math.floor(rel)) & 1) === 0 ? 1 : 0) : way === 3 ? 0.2 + 0.8 * tail(rel * 2) : 1;
      return on * (0.55 + 0.45 * E);
    }
    // from a hint to full power as the tension rises
    if (sec === "build") return smooth(0.3, 0.95, d.ear[0]) * 0.8 * (p.sync < 0.3 ? 1 : 0.35 + 0.65 * tail(rel * (d.ear[0] > 0.7 ? 2 : 1)));
    // slow sheet over the audience in some breaks
    if (sec === "break") return hash(seed ^ 0x1a5e) < 0.35 + 0.45 * p.intensity ? 0.45 * smooth(0, 0.15, q) : 0;
    // in the groove, only the last two bars of some phrases
    if (sec === "groove") return q > 0.75 && hash(seed + phrase * 77) < p.intensity ? tail(rel) * (0.4 + 0.5 * E) : 0;
    return 0;
  }

  /** figure, size and rotation of the lasers, and the check that keeps them over the audience */
  private lasers(out: Float32Array, d: Director, p: AutoParams, rel: number): void {
    const { rig, dir } = this, fx = rig.fixtures, seed = d.scene!.seed, sec = d.play;
    const phrase = this.phraseNo, T = d.ear[0];
    for (let k = 0; k < fx.length; k++) {
      const me = fx[k];
      if (me.role !== "lasers" || !p.roles.lasers) continue;
      const f = this.mirror ? fx[me.twin] : me, o = me.base * L_STRIDE, m = me.inv;
      if (me.movable && !me.scanner) panTiltDir(me.invertPan ? -this.pan[k] : this.pan[k], me.invertTilt ? -this.tilt[k] : this.tilt[k], dir);
      else { dir[0] = 0; dir[1] = 1; dir[2] = 0; }
      const a = dir[0], b = dir[1], c = dir[2];
      const half = laserRoom(me.x, me.y, me.z, m[0] * a + m[4] * b + m[8] * c, m[1] * a + m[5] * b + m[9] * c, m[2] * a + m[6] * b + m[10] * c, this.venue);
      if (half < 5) {
        for (let e = me.base; e < me.base + me.count; e++) out[e * L_STRIDE + A.Dimmer] = 0;
        continue;
      }
      if (me.figures.length) out[o + A.Macro] = me.figures[Math.floor(hash(seed * 5 + (sec === "drop" || sec === "groove" ? phrase : 0) * 613) * me.figures.length * 0.9999)];
      // sizes are taken as the widest common projector (50 degrees to each side)
      const max = clamp01((half - 5) / 50), ph = this.motion * TAU;
      const open = sec === "build" ? 0.1 + 0.9 * T : sec === "drop" ? 0.6 + 0.4 * Math.cos(ph) : 0.8 + 0.2 * Math.sin(ph * 0.5);
      out[o + A.FxSize] = max * open;
      const spin = (0.03 + 0.5 * p.speed * p.speed) * (sec === "drop" ? 1 : sec === "build" ? 0.3 + T : 0.25);
      out[o + A.FxRot] = spin * (hash(seed + 5) < 0.5 ? -1 : 1) * (this.mirror && me !== f ? -1 : 1);
      out[o + A.MacroSpeed] = clamp01(p.speed * (sec === "drop" ? 1 : 0.5));
    }
  }

  private aim(out: Float32Array, dt: number, d: Director, p: AutoParams, mix: number): void {
    const { rig, venue, pan, tilt, pt } = this;
    const s = d.scene!, fx = rig.fixtures, st = venue.stage, cr = venue.crowd;
    const ar = venue.area, yaw = ((ar?.yaw ?? 0) * Math.PI) / 180, cYaw = Math.cos(yaw), sYaw = Math.sin(yaw);
    const wide = Math.max(3, rig.size[0]) * (0.35 + 0.9 * s.spread);
    // figures shrink to the frame instead of piling up on its edges
    const ph = (this.riffOn ? this.riffPose : this.pose) * TAU, W = ar ? Math.min(wide, ar.w * 0.42) : wide;
    const free = lerp(18, 480, p.speed * p.speed * 0.6 + p.speed * 0.4) * (0.5 + 0.7 * d.energy);
    // cruising speed of the beams (degrees/s in the air): one for the whole rig, and it only changes little by little.
    // Nothing that is lit goes faster, not even in a drop; nobody runs in calm music
    const cruise = (d.play === "drop" ? 88 : d.play === "groove" ? 70 : d.play === "build" ? 50 + 30 * this.height : 45) * (p.inhuman > CLEAR ? 1.7 : 1) * lerp(0.35, 1.05, Math.sqrt(p.speed));
    const wish = Math.min(free, lerp(cruise, Math.min(cruise, 14 + 27 * clamp01(d.heat / 0.3)), smooth(0.2, 0.7, this.quiet)));
    this.pace = this.pace > 0 ? this.pace + (wish - this.pace) * Math.min(1, dt / 1.2) : wish;
    const pace = this.pace;
    const mir = this.mirror, axis = rig.center[0];
    // a change of place is done in the dark, except when the show is so slow that a glide looks good; an impact keeps its light
    const hide = pace > 30, calmHit = d.hit < 0.35 && !this.impact;
    const shut = dt / lerp(lerp(0.45, 0.09, p.sync), 0.6, this.quiet), open = dt / lerp(0.6, 0.07, p.sync);
    // the brighter the room should be, the more the wide lights open and spread over it instead of following the figure
    const flood = smooth(0.15, 0.85, p.ambient) * 0.85;
    const room = venue.crowd[2] - venue.stage[2];
    // height of the beams, 0..1: down to the edge of the stage, over the audience from the first rows to the last ones,
    // and above their heads (up to the sky in the open air)
    let liftY = 0, liftZ = 0;
    const lift = (v: number): void => {
      const q = clamp01(v), on = Math.min(1, q / 0.7), over = Math.max(0, q - 0.7) / 0.3;
      liftZ = st[2] + room * lerp(0.3, 1.45, on ** 1.3); liftY = cr[1] + over * (p.outdoor ? 14 : 5);
    };
    // half of the sweeps go up and down instead of from side to side
    const nod = hash(s.seed * 7 + 5) < 0.5, rest = 0.3 + 0.25 * hash(s.seed * 11 + 3), sinP = Math.sin(ph);
    // one swing lasts two beats in a drop, four in a groove (slow controls, twice that); it moves fast and rests on the beat
    this.agile = d.heat > (this.agile ? 0.5 : 0.65);
    const act = d.play === "drop" ? 1 : d.play === "groove" ? 0.8 : d.play === "build" ? 0.35 + 0.5 * d.rise : 0;
    const at = this.early ? this.nextLook : this.look, cue: Look | null = at ? LOOKS[at] : null, tm = this.teams, mv = this.mv;
    const relay = this.relayT > 0 || this.early, onBeat = fract(this.beatPos) < 0.2;
    const bend = this.early ? this.nextBend : this.bend;
    let heads = 0, away = 0;
    const slow = (p.speed < 0.3 ? 2 : 1) * (this.quiet > 0.4 ? 2 : 1), dance = cue || this.soloOn || d.locked ? 0 : act * smooth(0.12, 0.45, p.speed) * smooth(0.25, 0.6, p.sync) * (1 - smooth(0.2, 0.45, this.quiet)) * (1 - d.hold);
    // following softly arrives a tenth of a second late: it looks ahead
    const ahead = 0.1 / Math.max(0.2, this.beatS);
    const step = (this.beatPos + ahead) / (d.play === "drop" ? (d.rage > 0.6 && p.speed > 0.55 ? 1 : 2) : d.play === "groove" && this.agile ? 2 : 4) / (p.speed < 0.4 ? 2 : 1) * (p.inhuman > CLEAR ? 2 : 1), way = Math.floor(hash(s.seed * 13 + this.phraseNo * 7) * 4);
    // sharp in a drop; in a groove it flows, so that a lit beam never seems to run
    const edge = d.play === "drop" ? 1.9 : 0.6, edgeN = Math.tanh(edge), snap = (q: number): number => Math.tanh(edge * Math.sin(Math.PI * (q - 0.25))) / edgeN;
    for (let k = 0; k < fx.length; k++) {
      const me = fx[k];
      const f = mir ? fx[me.twin] : me; // a mirrored light draws its partner's figure
      const e0 = rig.elem[me.e0], o = me.base * L_STRIDE;
      // element 0 is the master of pixel fixtures
      if (e0 !== me.base) {
        out[o + A.Dimmer] = (p.roles[me.role] ? 1 : 0) * mix;
        out[o + A.ColorR] = this.rgb[me.e0 * 3]; out[o + A.ColorG] = this.rgb[me.e0 * 3 + 1]; out[o + A.ColorB] = this.rgb[me.e0 * 3 + 2];
      }
      if (!me.movable || !p.roles[me.role]) continue;
      const ux = f.n > 1 ? f.u * 2 - 1 : 0, par = f.index & 1 ? -1 : 1, side = ux < 0 ? -1 : 1;
      // who looks at the stage and who at the audience (symmetric pairs)
      const pair = mir ? Math.min(f.index, f.n - 1 - f.index) : f.index;
      const hh = hash(s.seed * 3 + pair * 977);
      const wantCrowd = smooth(-0.12, 0.12, p.focus * 1.24 - 0.12 - hh + (d.play === "drop" ? 0.12 * p.focus : 0));
      this.crowdMix[k] += (wantCrowd - this.crowdMix[k]) * Math.min(1, dt * (0.4 + 3 * p.speed * (1 - this.quiet)));
      if (this.entering && hide) this.crowdMix[k] = wantCrowd;
      const m = this.crowdMix[k];
      // aim centre: performer / a bit over the heads of the audience
      const cx = lerp(st[0], cr[0], m), cy = lerp(st[1], cr[1], m), cz = lerp(st[2], cr[2], m);
      const w = W * lerp(0.45, 1, m), a = ph + f.u * TAU * s.spread;
      let x = cx, y = cy, z = cz, v = rest;
      // beams that stand still say little when they are alone
      const form = (this.soloOn || (this.compact > 0.4 && this.quiet > 0.4)) && (s.form === "fan" || s.form === "cross" || s.form === "sky" || s.form === "lattice") ? (["sweep", "circle", "wave"] as const)[d.fewSeed % 3] : s.form;
      const kt = mir ? me.twin : k, own0 = cue && tm.of[kt] >= 0 ? cue.jobs[tm.of[kt]] : null, job = own0 && bend ? turned(own0) : own0;
      if (job) {
        // the second team goes against the first one: that is what gives depth
        const tu = tm.n[kt] > 1 ? tm.u[kt] * 2 - 1 : 0, against = tm.of[kt] === 1 ? 0.5 : tm.of[kt] === 2 ? 0.25 : 0;
        moveOf(job[1], (this.beatPos + ahead) / (Math.max(job[2], me.role === "wash" ? 8 : 0) * slow) + against - 0.03, tu, tm.at[kt] & 1 ? -1 : 1, this.height, mv);
        x = cx + mv[0] * w; v = mv[1];
      } else switch (form) {
        case "fan": x += ux * w * 1.3; v = 0.42 + 0.36 * sinP; break;
        case "cross": x -= ux * w * 1.4; v = 0.42 + 0.34 * Math.sin(ph + ux); break;
        case "sky": x = f.x + ux * w * 0.8 + sinP * w * 0.3; y = lerp(f.y - 3, f.y + 8, m); z = f.z + lerp(1, 4, m); v = 0.6 + 0.35 * Math.cos(ph); break;
        case "sweep":
          if (nod) { x += ux * w; v = 0.45 + 0.45 * Math.sin(ph + ux * 0.6); }
          else { x += sinP * w * 1.4 + ux * w * 0.35; v = rest + 0.18 * Math.cos(ph * 2); }
          break;
        case "circle": x += Math.cos(a) * w * 0.8; z += Math.sin(a) * w * 0.6 * 0.3; v = 0.42 + 0.34 * Math.sin(a); break;
        case "wave": x += ux * w; y += (Math.sin(a) * 0.5 + 0.5) * 1.25; v = 0.45 + 0.45 * Math.sin(a); break;
        case "focus": {
          // every beam crosses in one travelling point
          x = cx + sinP * w * 0.7; z = st[2] + Math.cos(ph) * 0.6; v = 0.4 + 0.36 * Math.sin(ph * 2);
          break;
        }
        case "vortex": {
          // straight beams between two twisted rings: a rotating hyperboloid
          const t = f.u * TAU + ph, tw = 2.1 + Math.sin(ph * 0.5) * 0.8;
          x = lerp(st[0], cr[0], m) + Math.cos(t + tw) * w; y = cy + (Math.sin(t + tw) * 0.5 + 0.5) * w * 0.12; v = 0.42 + 0.36 * Math.sin(t + tw);
          break;
        }
        case "lattice": {
          // two families of parallel beams that cut each other
          const sw = 0.55 + 0.3 * sinP;
          x = f.x + par * w * sw * 1.2; z = f.z + 1.5 + par * Math.cos(ph); v = 0.42 + par * 0.3 * Math.cos(ph);
          break;
        }
        case "orbit": {
          // points of a rotating sphere (golden angle)
          const g = f.index * 2.39996 + ph, yy = f.n > 1 ? 1 - 2 * f.u : 0, rr = Math.sqrt(Math.max(0, 1 - yy * yy * 0.8));
          x = cx + Math.cos(g) * rr * w; z = cz + Math.sin(g) * rr * w * 0.2; v = 0.42 + 0.15 * yy + 0.3 * Math.sin(g) * rr;
          break;
        }
        default: {
          const q = this.pn.in;
          q[0] = mir ? Math.abs(ux) : ux; q[1] = f.row * 0.5; q[2] = sinP; q[3] = Math.cos(ph); q[4] = Math.sin(ph * 0.5); q[5] = 0; q[6] = 0; q[7] = 0; q[8] = 0;
          this.pn.run();
          x = cx + this.pn.out[2] * w * 1.5 * (mir ? side : 1); v = 0.45 + 0.5 * this.pn.out[3];
        }
      }
      // heads dance: the whole row nods, ripples, opens in scissors or swings with the beat, over the figure of the scene
      if (dance > 0) {
        const w1 = snap(way === 0 ? step : way === 1 ? step - Math.abs(ux) * 0.5 : way === 2 ? step + (par > 0 ? 0 : 1) : step * 0.5 + 0.25);
        if (way === 3) x += w1 * w * 0.7 * dance; else v += w1 * 0.42 * dance;
        if (way === 2) x += w1 * w * 0.25 * dance;
      }
      // over the audience the height rules; on the stage the beams only nod around the performer
      if (job || form !== "sky" || !p.outdoor) { lift(v); y = lerp(y + (v - 0.42) * 2.5, liftY, m); z = lerp(z, liftZ, m); }
      if (this.picWant < 0) this.pic[k] = -1;
      else {
        // each light goes to its next place while it is off; the one that never goes off holds the picture
        if (this.pic[k] < 0 || this.fixLevel[k] < 0.08) this.pic[k] = this.picWant;
        const q = PICTURES[this.pic[k]](ux), R = ar ? ar.w * 0.42 : Math.max(4, rig.size[0]);
        x = axis + q[0] * R; y = lerp(st[1], cr[1], m) + Math.max(0, q[1] - 0.3) * 8; z = st[2] + lerp(q[2] * 0.35, q[2] * 1.2, m) * room;
      }
      if (flood > 0 && me.filler && this.solo[k] === 0) {
        // an even grid over the floor, from the stage to the back of the audience
        const gz = fract(0.2 + (mir ? Math.min(f.index, f.n - 1 - f.index) : f.index) * 0.618);
        if (ar) {
          const lx = ux * ar.w * 0.42, lz = (gz - 0.5) * ar.d * 0.85;
          x = lerp(x, ar.x + cYaw * lx + sYaw * lz, flood); y = lerp(y, ar.y + 0.1, flood); z = lerp(z, ar.z - sYaw * lx + cYaw * lz, flood);
        } else {
        x = lerp(x, axis + ux * Math.max(3, rig.size[0]) * 1.1, flood);
        y = lerp(y, 0.5, flood);
        z = lerp(z, lerp(st[2], cr[2] + room * 0.3, gz), flood);
        }
      }
      // before the drop the beams gather in one point; then they burst open
      if (d.hold > 0) { const h = 0.75 * d.hold * smooth(0.2, 0.6, p.sync); x = lerp(x, axis, h); y = lerp(y, cy + 2, h); z = lerp(z, cz, h); }
      if (mir) {
        if (me !== f) x = 2 * axis - x;
        else if (Math.abs(me.x - axis) < 0.05) x = axis;
      }
      if (ar) {
        const dx = x - ar.x, dz = z - ar.z, hw = Math.max(0.1, ar.w / 2 - 0.3), hd = Math.max(0.1, ar.d / 2 - 0.3);
        const lx = Math.max(-hw, Math.min(hw, cYaw * dx - sYaw * dz)), lz = Math.max(-hd, Math.min(hd, sYaw * dx + cYaw * dz));
        x = ar.x + cYaw * lx + sYaw * lz; z = ar.z - sYaw * lx + cYaw * lz;
        y = Math.max(ar.y + 0.1, p.outdoor ? y : Math.min(y, ar.y + ar.h - 0.2));
      } else if (y < 0.3) y = 0.3;
      // under a roof a light that hangs has nothing to look for above itself (inv[5] = how upright its base stands)
      if (!p.outdoor && (me.inv[5] < 0 || me.y > 2.5)) y = Math.min(y, me.y - 0.3 - 0.1 * Math.hypot(x - me.x, z - me.z));
      // moving lasers fly over the audience
      if (me.role === "lasers") y = Math.max(y, me.y + 0.36 * Math.hypot(x - me.x, z - me.z), (ar?.y ?? 0) + 5);
      const gx = x - me.x, gy = y - me.y, gz = z - me.z, { gate, move, moveT, velP, velT, lag, farWas, own, wasP, wasT, relayed } = this;
      if (!hide && move[k] < 3 && !relayed[k]) move[k] = 0;
      if (move[k] === 1) {
        moveT[k] -= dt;
        if (this.fixLevel[k] < 0.05) { move[k] = 3; moveT[k] = 0; gate[k] = 0; } else if (moveT[k] <= 0 && calmHit) move[k] = 2;
      }
      if (move[k] === 2) {
        gate[k] = Math.max(0, gate[k] - shut);
        if (gate[k] === 0) { move[k] = 3; moveT[k] = 0; }
      } else if (move[k] === 3) gate[k] = 0;
      else if (move[k] === 0) gate[k] = Math.min(1, gate[k] + (hide ? open : dt / 0.4));
      if (aimDir(me, gx, gy, gz, pan[k], tilt[k], pt)) {
        const dp = pt[0] - pan[k], dtl = pt[1] - tilt[k];
        // how fast its figure goes, without the jumps: that is the speed that the eye expects of this beam
        const fig = Math.hypot((pt[0] - wasP[k]) * Math.sin((pt[1] * Math.PI) / 180), pt[1] - wasT[k]) / dt;
        if (fig < pace * 2) own[k] += (fig - own[k]) * Math.min(1, dt / 1.5);
        wasP[k] = pt[0]; wasT[k] = pt[1];
        // in an impact nobody hides: who has to go elsewhere waits, almost still, until it has passed
        const top = relay && !calmHit && farWas[k] > 25 ? 14 : Math.min(pace, Math.max(22, own[k] * 1.7));
        if (move[k] === 3) {
          // closed: it travels as fast as it can, and does not open until it is there
          const far = Math.max(Math.abs(dp), Math.abs(dtl)), kk = far > dt * 420 ? (dt * 420) / far : 1;
          pan[k] += dp * kk; tilt[k] += dtl * kk;
          velP[k] = velT[k] = lag[k] = 0; farWas[k] = 999;
          const there = far < dt * 420 + 3;
          // in a relay they all come back together, on a beat
          if ((moveT[k] += dt) > 1.2 || (there && (!relayed[k] || (!this.early && (onBeat || this.quiet > 0.4))))) { move[k] = 0; relayed[k] = 0; }
        } else {
          // what counts is how fast the beam sweeps the air, not each motor
          const sn = Math.sin((tilt[k] * Math.PI) / 180), far = Math.max(Math.hypot(dp * sn, dtl), Math.abs(dp) * 0.5);
          const want = Math.min(top, far * 8), kv = far > 1e-4 ? want / far : 0;
          let ax = dp * kv - velP[k], at = dtl * kv - velT[k];
          // it starts, brakes and turns round softly
          const change = Math.max(Math.hypot(ax * sn, at), Math.abs(ax) * 0.5), most = pace * 7 * dt;
          if (change > most) { ax *= most / change; at *= most / change; }
          velP[k] += ax; velT[k] += at;
          const air = Math.max(Math.hypot(velP[k] * sn, velT[k]), Math.abs(velP[k]) * 0.5);
          if (air > pace) { velP[k] *= pace / air; velT[k] *= pace / air; }
          pan[k] += velP[k] * dt; tilt[k] += velT[k] * dt;
          // its place has jumped, or it stays too far behind: at this speed it would never arrive in time
          lag[k] = far < 12 ? 0 : far > farWas[k] + 15 && far > 25 ? 9 : far > 30 ? lag[k] + dt : lag[k];
          farWas[k] = far;
          if (relay && calmHit && move[k] < 2 && far > 10) {
            // another picture: dark at once
            relayed[k] = 1; moveT[k] = 0;
            if (this.covers || this.riffOn || this.soloOn || (pair & 1) === 0) move[k] = 2; else { move[k] = 1; moveT[k] = this.beatS; }
          } else if (move[k] === 0 && lag[k] > 1.2) {
            // dark already: it goes now. Lit: it closes; without other lights to cover, half of them first and the rest one beat later
            if (this.fixLevel[k] < 0.03) { move[k] = 3; moveT[k] = 0; gate[k] = 0; }
            else if (hide && calmHit) { move[k] = 1; moveT[k] = this.covers || this.riffOn || this.soloOn || (pair & 1) === 0 ? 0 : this.beatS; relayed[k] = this.riffOn ? 0 : 1; }
          }
        }
      }
      if (me.role === "heads") { heads++; if (relayed[k] && gate[k] < 0.6) away++; }
      out[o + A.Pan] = pan[k]; out[o + A.Tilt] = tilt[k];
      // alone: narrow beams for heads
      if (this.soloOn && me.role === "heads" && me.zoomMax - me.zoomMin > 1) out[o + A.Zoom] = lerp(me.zoomMin, me.zoomMax, 0.12);
      else if (me.zoomMax - me.zoomMin > 1) out[o + A.Zoom] = lerp(me.zoomMin, me.zoomMax, lerp(clamp01(s.zoom * (0.7 + 0.3 * Math.sin(ph + ux))), 1, me.filler ? flood : 0));
      if (me.role === "heads" && !this.soloOn && me.zoomMax - me.zoomMin > 1) {
        const z = (out[o + A.Zoom] - me.zoomMin) / (me.zoomMax - me.zoomMin), book = cue && !this.riffOn && !d.locked, x = fract((this.beatPos - this.lookFrom) / 8) * 8;
        const want = (book && this.impact) || (d.blackout && d.play === "build") ? 0.9 : book && at === "forge" ? (x < 1.5 || x >= 7 ? 0.9 : 0.06) : z;
        // in the dark it jumps; lit, it opens and closes like a hand
        this.wide[k] = this.fixLevel[k] < 0.03 ? want : this.wide[k] + (want - this.wide[k]) * (1 - Math.exp(-dt / 0.35));
        out[o + A.Zoom] = lerp(me.zoomMin, me.zoomMax, this.wide[k]);
      }
      if (this.compact > 0.4) {
        // the big moments open the few beams that there are, and the fast ones close them
        const big = this.riffOn ? this.riffAll && this.voice.kind === "hit" : d.rage > 0.2 || d.hit > 0.2;
        if (me.prism) { out[o + A.Prism] = big || (this.quiet > 0.5 && hash(s.seed + 41) < 0.5) ? 1 : 0; out[o + A.PrismRot] = big ? 0.5 : 0.06; }
        if (this.riffOn && me.zoomMax - me.zoomMin > 1) out[o + A.Zoom] = lerp(me.zoomMin, me.zoomMax, big ? 0.9 : this.voice.kind === "swell" ? 0.2 + 0.7 * this.voice.level : 0.15);
      }
      if (me.gobos > 0 && s.gobo > 0 && !(me.filler && flood > 0.3)) out[o + A.Gobo] = 1 + ((s.gobo - 1) % me.gobos);
      // the look of the beam does not change either until it is dark
      const z0 = o + A.Zoom, g0 = o + A.Gobo;
      if (move[k] === 1 || move[k] === 2) {
        if (me.zoomMax - me.zoomMin > 1) out[z0] = this.kept[k * 2];
        if (me.gobos > 0) out[g0] = this.kept[k * 2 + 1];
      } else { this.kept[k * 2] = out[z0]; this.kept[k * 2 + 1] = out[g0]; }
    }
    // a rig without heads on the move needs no cover
    this.coverWant = heads > 0 ? Math.min(1, (1.5 * away) / heads) : 0;
    if (calmHit) this.relayT = Math.max(0, this.relayT - dt);
  }

  private smoke(out: Float32Array, now: number, d: Director, p: AutoParams, mix: number): void {
    if (p.haze > 0.3 && d.hit > 0.5 && this.lastHit <= 0.5 && now > this.smokeNext) {
      this.smokeUntil = now + 0.8 + 1.8 * p.haze;
      this.smokeNext = now + 90 - 60 * p.haze;
    }
    this.lastHit = d.hit;
    for (const f of this.rig.fixtures) {
      if (f.role !== "smoke" || !p.roles.smoke) continue;
      const o = f.base * L_STRIDE;
      out[o + A.Dimmer] = mix;
      out[o + A.Fog] = f.hazer ? p.haze * 0.7 * mix : now < this.smokeUntil ? mix : 0;
      out[o + A.Fan] = f.hazer ? 0.3 + 0.4 * p.haze : 0.8;
    }
  }
}
