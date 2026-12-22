/**
 * Show director: remembers everything since the show began and decides what the show needs now. It reads the
 * analyzer (fast) and the ear network (5 Hz), follows the musical section, keeps the long-term state (arc,
 * reserve, fatigue, novelty, contrast, darkness) and chooses scenes, palettes, blackouts and hits.
 */
import type { Analyzer } from "./analyzer.ts";
import { SECTIONS, type Ear, type Section } from "./ear.ts";
import { mulberry, type TasteNet } from "./nets.ts";
import { Repertoire } from "./scene.ts";
import { PALETTES, type AutoParams, type Moment, type Scene, type SceneSection } from "./types.ts";

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const ARC: [number, number][] = [[0, 0.55], [0.15, 0.65], [0.45, 0.85], [0.6, 0.95], [0.85, 1], [0.93, 0.65], [1, 0.4]];
const MOMENT_ARC: Record<Exclude<Moment, "auto">, number> = { warmup: 0.5, build: 0.75, peak: 1, release: 0.55, closing: 0.35 };

export class Director {
  params: AutoParams;
  readonly rep = new Repertoire();
  readonly taste: TasteNet;
  rand: () => number;

  // ---- live show state (since the show started)
  elapsed = 0;
  moment: Exclude<Moment, "auto"> = "warmup";
  section: Section = "calm";
  /** beat at which the current section began (phrases are counted from here) */
  sectionBeat = 0;
  sectionTime = 0;
  energy = 0.3;
  music = 0;
  arc = 0.5;
  reserve = 0.5;
  fatigue = 0;
  novelty = 0;
  contrast = 0.5;
  /** measured fraction of the rig that has been dark (about the last 40 s) */
  dark = 0.4;
  drops = 0;
  lastDrop = -1e9;
  /** strength of the running drop hit, decays */
  hit = 0;
  blackout = false;
  /** 0..1: the music is resting, so the light rests too whatever the controls say (slow, soft, no flicker) */
  quiet = 0;
  dropIn = 0;
  scene: Scene | null = null;
  recalled = false;
  sceneBeat = 0;
  /** counts scene changes (the renderer watches it) */
  sceneNo = 0;
  colors: string[] = ["#ffffff"];
  colorStep = 0;
  paletteName = "";
  paletteTime = 0;
  /** smoothed copies of the ear's values */
  readonly ear = new Float32Array(8);
  signalLost = 0;

  private probs = new Float32Array(SECTIONS.length);
  private cand: Section = "calm";
  private candN = 0;
  private bassGone = 0;
  private kickAge = 99;
  private armed = 0;
  private bo = 0;
  private boRest = 0;
  private fallAge = 99;
  // ---- breaths: short holes in the rhythm
  /** how sure a kick is on each half beat of the bar (broken rhythms have kicks between two beats) */
  private kickP = new Float32Array(8);
  /** usual level of the bass on a beat with kick, and its maximum around the current beat */
  private lowOn = 0.8;
  private lowPk = 0;
  private lastKick = -99;
  private checked = 0;
  /** where in the phrase (8 bars) the holes fall */
  private gaps = new Float32Array(64);
  private lastBeat = 0;
  private breath = 0;
  private breathRest = 0;
  // ---- what the memory of the song announces (beats of the counter; -1 = nothing)
  planDrop = -1;
  planBreak = -1;
  planHole = [-1, -1];
  /** the song is known and its place is sure: act in advance. If not, it is only a hint */
  planSure = false;
  /** an announced drop did not come */
  planWrong = false;
  dropSure = false;
  private dropCheck = -1;
  private planned = 0;
  private checkBass = 0;
  /** seconds spent in a build-up since the last drop */
  private built = 0;
  private lastBar = -1;
  private lightLo = 0.5;
  private lightHi = 0.5;
  private prevLevel = 0;
  private pendingScene = false;
  private asked = "";
  private custom: string[] | null = null;

  constructor(params: AutoParams, taste: TasteNet, seed = 1) {
    this.params = params;
    this.taste = taste;
    this.rand = mulberry(seed);
  }

  reset(): void {
    this.elapsed = 0; this.drops = 0; this.lastDrop = -1e9; this.reserve = 0.5; this.fatigue = 0; this.novelty = 0;
    this.section = "calm"; this.sectionTime = 0; this.scene = null; this.rep.recent.length = 0; this.hit = 0; this.blackout = false;
    this.dark = this.params.darkness; this.armed = 0; this.probs.fill(0); this.ear.fill(0); this.paletteTime = 0; this.bo = 0;
    this.planDrop = this.planBreak = this.dropCheck = -1; this.planHole = [-1, -1]; this.planSure = this.planWrong = this.dropSure = false; this.planned = 0;
    this.quiet = 0; this.kickP.fill(0); this.gaps.fill(0); this.breath = 0; this.breathRest = 0; this.built = 0;
  }

  /** once per ear run (5 Hz) */
  hear(ear: Ear, a: Analyzer, beat: number): void {
    let best = 0;
    for (let i = 0; i < SECTIONS.length; i++) {
      this.probs[i] += (ear.sections[i] - this.probs[i]) * 0.45;
      if (this.probs[i] > this.probs[best]) best = i;
    }
    for (let i = 0; i < 8; i++) this.ear[i] += (ear.values[i] - this.ear[i]) * (i < 3 ? 0.35 : 0.12);
    let s = SECTIONS[best];
    if (a.silent) s = "silence";
    // the network alone may call a drop only if the bass is really there
    if (s === "drop" && a.groups[0] < 0.4) s = this.section;
    // the short hole before a drop is part of the build-up
    if (s === "silence" && this.armed > 0 && this.signalLost < 3) s = this.section;
    // the memory knows better: the network needs a second or two to notice a change
    if (this.planned > 0 && s !== "silence") return;
    if (s === "drop" && this.waiting(beat)) return;
    if (s === this.section) { this.candN = 0; return; }
    if (s === this.cand) this.candN++;
    else { this.cand = s; this.candN = 1; }
    const need = s === "silence" ? 5 : this.sectionTime < 4 ? 8 : 3;
    if (this.candN >= need && this.probs[best] > 0.45) this.enter(s, beat);
  }

  /** two drops close together need a real build-up between them; if not, it is only the rhythm coming back */
  private due(): boolean {
    return this.elapsed - this.lastDrop > 30 || this.built > 4;
  }

  /** the real drop is known to come a bit later */
  private waiting(beat: number): boolean {
    return this.planSure && this.planDrop - beat > 0.3 && this.planDrop - beat < 12;
  }

  /** act on what the memory announces, exactly on the beat */
  private foresee(dt: number, a: Analyzer, beat: number): void {
    const p = this.params, sec = 60 / a.bpm, left = this.planDrop - beat, dark = p.sync > 0.35 && p.darkness > 0.05;
    this.planned -= dt;
    this.dropSure = false;
    if (this.dropCheck >= 0 && beat > this.dropCheck + 1.6) {
      // the bass did not come: it was not the same song after all
      if (this.checkBass < 0.5 && this.section === "drop") { this.drops--; this.lastDrop = -1e9; this.hit = 0; this.section = "build"; this.planned = 0; this.planWrong = true; this.planSure = false; }
      this.dropCheck = -1;
    }
    if (!this.planSure || a.silent) return;
    if (this.planDrop >= 0 && left <= 0 && left > -0.6 && this.section !== "drop") {
      this.armed = 1;
      this.enter("drop", this.planDrop, true);
    } else if (left > 0 && left <= 32 && this.section !== "drop") {
      this.dropSure = true;
      // the last beat before it is dark
      if (left <= 1 && dark) this.bo = Math.max(this.bo, left * sec);
    }
    const br = beat - this.planBreak;
    if (this.planBreak >= 0 && br >= 0 && br < 1 && (this.section === "drop" || this.section === "groove")) { this.enter("break", this.planBreak); this.planned = 2.5; this.planBreak = -1; }
    const [h0, h1] = this.planHole;
    if (h0 >= 0 && beat >= h0 - 0.02 && beat < h1 && dark && this.section !== "build" && this.lastKick < h0 - 0.3) this.breath = Math.max(this.breath, (h1 - beat) * sec);
  }

  /** may the show go dark by itself? */
  private canDark(): boolean {
    return this.params.sync > 0.35 && this.params.darkness > 0.05 && this.breathRest <= 0 && (this.section === "groove" || this.section === "drop" || this.section === "build");
  }

  /** the rhythm stopped for a moment: dark until it comes back (at most to the next bar line) */
  private breathe(beats: number, bpm: number): void {
    if (this.breath <= 0 && !this.canDark()) return;
    if (this.breathRest <= 0) this.breathRest = ((16 - 10 * this.params.contrast) * 60) / bpm;
    this.breath = Math.max(this.breath, (beats * 60) / bpm);
  }

  /** every 10 ms of audio: is the kick that should have sounded on this beat missing? */
  private listen(a: Analyzer, beat: number): void {
    const low = a.groups[0], rel = beat - a.barOffset;
    if (a.fired[0]) {
      this.lastKick = beat;
      if (this.breath > 0 && low > this.lowOn - 0.2) this.breath = 0; // back at once, with the kick
    }
    const near = Math.round(rel * 2), off = rel - near / 2;
    if (off > -0.12 && off < 0.2) this.lowPk = Math.max(this.lowPk, low);
    else if (off >= 0.2 && this.checked !== near) {
      this.checked = near;
      // memories are kept in absolute half beats: the first beat of the bar may be corrected on the way
      const i = (((near % 8) + 8) % 8) / 2, n = near + a.barOffset * 2, g = ((n % 64) + 64) % 64, q = ((n % 8) + 8) % 8;
      const kick = this.lastKick > beat - off - 0.25;
      if (kick) this.lowOn += (this.lowPk - this.lowOn) * 0.2;
      const gone = !kick && this.kickP[q] > 0.68 && a.confidence > 0.3 && this.lowPk < this.lowOn - 0.1;
      this.gaps[g] += gone ? (1 - this.gaps[g]) * 0.6 : kick ? -0.45 * this.gaps[g] : 0;
      this.kickP[q] += kick ? (1 - this.kickP[q]) * 0.3 : -0.2 * this.kickP[q];
      // on the first beat the whole bar may be empty: half of it dark is enough
      if (gone) this.breathe(i === 0 ? 1.85 : 3.85 - i, a.bpm);
      this.lowPk = 0;
    }
  }

  private enter(s: Section, beat: number, forced = false): void {
    // still building right after a "drop": it was a false alarm, keep waiting for the real one
    if (s === "build" && this.section === "drop" && this.sectionTime < 4 && this.lastDrop > this.elapsed - 5) { this.drops--; this.lastDrop = -1e9; }
    this.section = s;
    this.sectionTime = 0;
    this.sectionBeat = Math.round(beat);
    this.candN = 0;
    if (s === "drop" && this.planSure && Math.abs(this.planDrop - beat) < 1) { this.planned = 3; this.dropCheck = this.planDrop; this.checkBass = 0; this.planDrop = -1; }
    // full power without a build-up before it is no surprise: change of scene, but no hit
    if (s === "drop" && this.armed > 0 && (forced || this.due())) {
      this.built = 0;
      this.breath = 0;
      this.drops++;
      this.lastDrop = this.elapsed;
      this.hit = 0.55 + 0.45 * this.reserve;
      this.reserve *= 0.35;
      this.bo = 0;
      this.armed = 0;
    }
    if (s === "build") this.armed = 30;
    this.pendingScene = true;
  }

  /**
   * Reflex, every 10 ms of audio: the bass coming back after a build-up is the drop. Reacts in a few hundredths of a
   * second, long before the network can be sure.
   */
  frame(a: Analyzer, beat: number): void {
    this.kickAge = a.fired[0] ? 0 : this.kickAge + 1;
    this.listen(a, beat);
    if (this.dropCheck >= 0 && beat > this.dropCheck - 0.1) this.checkBass = Math.max(this.checkBass, a.groups[0]);
    if (a.groups[0] < 0.5) { this.bassGone += 0.01; return; }
    // the network has to expect it: kicks also come back at the start of a build-up
    // after a hole in the music little proof is enough; without it the network must be sure
    const hole = this.fallAge < 2.5;
    if (this.waiting(beat)) return;
    const hinted = this.planDrop >= 0 && Math.abs(beat - this.planDrop) < 0.75;
    const expected = hinted ? true : hole ? this.ear[1] > 0.35 || this.ear[0] > 0.8 : this.ear[1] > 0.6 && a.level > 0.7 && a.groups[0] > 0.7;
    if (expected && this.kickAge < 9 && this.armed > 0 && this.bassGone > 0.35 && a.level > 0.55 && a.groups[0] > 0.6 && this.section !== "drop" && this.elapsed - this.lastDrop > 6 && this.due()) this.enter("drop", beat);
    // single kicks of the build-up do not reset the count at once
    this.bassGone = Math.max(0, this.bassGone - 0.03);
  }

  /** the operator asks for a hit now */
  forceDrop(beat: number): void {
    this.armed = 1;
    this.enter("drop", beat, true);
    this.hit = 1;
  }

  /** every engine tick. `lit` = fraction of lights on, `light` = mean level of the last frame */
  tick(dt: number, a: Analyzer, beat: number, barOffset: number, lit: number, light: number): void {
    const p = this.params;
    this.elapsed += dt;
    this.sectionTime += dt;
    this.signalLost = a.silent ? this.signalLost + dt : 0;

    // ---- moment and arc of the night
    const q = clamp01(this.elapsed / (p.duration * 60));
    this.moment = p.moment !== "auto" ? p.moment : q < 0.15 ? "warmup" : q < 0.45 ? "build" : q < 0.85 ? "peak" : q < 0.93 ? "release" : "closing";
    let arc = MOMENT_ARC[this.moment];
    if (p.moment === "auto") {
      let i = 1;
      while (i < ARC.length - 1 && ARC[i][0] < q) i++;
      const [x0, y0] = ARC[i - 1], [x1, y1] = ARC[i];
      arc = y0 + (y1 - y0) * clamp01((q - x0) / (x1 - x0));
    }
    this.arc += (arc - this.arc) * Math.min(1, dt * 0.5);

    this.armed = this.section === "build" || this.ear[1] > 0.5 ? Math.max(this.armed, 8) : Math.max(0, this.armed - dt);

    if (this.section === "build") this.built += dt;
    else if (this.section === "calm" || this.section === "groove") this.built = Math.max(0, this.built - dt * 0.5);

    // darkness right before the drop: when the music opens a gap, or when the drop is a beat away
    this.foresee(dt, a, beat);
    const falling = this.prevLevel - a.level;
    this.prevLevel += (a.level - this.prevLevel) * Math.min(1, dt * 2.5);
    this.boRest -= dt;
    this.fallAge = falling > 0.22 || a.level < 0.4 ? 0 : this.fallAge + dt;
    if (this.armed > 0 && this.section === "build" && falling > 0.22 && this.bo <= 0 && this.boRest <= 0 && p.sync > 0.35 && p.darkness > 0.05) {
      this.bo = Math.min(2.2, (4 * 60) / a.bpm) * (0.4 + 0.6 * Math.min(1, p.darkness * 1.6));
      this.boRest = 12;
    }
    this.bo -= dt;
    // the hole that came at this point of the last phrases is expected again: dark exactly on the beat. If the kick
    // does sound, the light is back with it
    this.breath -= dt;
    this.breathRest -= dt;
    const bt = Math.floor((beat - barOffset) * 2);
    if (bt !== this.lastBeat) {
      this.lastBeat = bt;
      const gap = (k: number): number => this.gaps[((k % 64) + 64) % 64];
      const n = bt + barOffset * 2, onset = gap(n) > 0.55 && gap(n - 1) < 0.55 && gap(n - 2) < 0.55;
      if (onset && this.kickP[((n % 8) + 8) % 8] > 0.6 && this.section !== "build" && this.canDark() && a.confidence > 0.3 && this.lastKick < beat - 0.3) this.breath = Math.max(this.breath, (0.4 * 60) / a.bpm);
    }
    this.blackout = this.bo > 0 || this.breath > 0;
    this.hit *= Math.exp(-dt * 1.6);

    // calm by section, or because the drums and the bass left before the network has noticed
    const rest = this.section === "calm" || this.section === "silence" ? 1 : this.section === "break" ? 0.85 : this.section !== "build" && beat - this.lastKick > 6 && a.groups[0] < 0.5 ? 0.7 : 0;
    this.quiet += (rest - this.quiet) * Math.min(1, dt / (rest > this.quiet ? 0.7 : 0.08));

    // ---- expected drop: next bar line that fits the network's "drop within 4 s"
    const known = this.planDrop - beat;
    if (this.planDrop >= 0 && known > 0 && (this.dropSure || (known <= 16 && this.section === "build"))) this.dropIn = known;
    else if (this.section !== "drop" && this.ear[1] > 0.45) {
      const inBar = 4 - ((((beat - barOffset) % 4) + 4) % 4);
      const left = this.section === "build" ? 16 - (((beat - this.sectionBeat) % 16) + 16) % 16 : inBar;
      this.dropIn = left <= (4.5 * a.bpm) / 60 ? left : inBar + 4;
    } else this.dropIn = 0;

    // ---- energy of the show
    const music = this.section === "silence" ? 0.08 : clamp01(this.ear[2] * 0.75 + a.level * 0.25);
    this.music += (music - this.music) * Math.min(1, dt * (this.section === "drop" ? 6 : 1.2));
    const kick = this.section === "drop" ? 0.15 * (0.5 + this.reserve) : 0;
    const e = clamp01((0.12 + 0.88 * p.intensity) * (0.4 + 0.6 * this.arc) * (0.18 + 0.95 * this.music) + kick - this.fatigue * 0.18);
    this.energy += (e - this.energy) * Math.min(1, dt * (e > this.energy ? 4 : 1.2));

    // ---- memory
    this.reserve = clamp01(this.reserve + dt * (this.energy < 0.45 ? 0.02 : -0.006));
    this.fatigue = clamp01(this.fatigue + dt * ((this.energy > 0.6 ? (this.energy - 0.5) * 0.022 : -0.016) + light * 0.004));
    const bars = (beat - this.sceneBeat) / 4;
    const patience = 40 - 24 * p.inhuman + 16 * p.repeat;
    this.novelty = clamp01(bars / patience);
    this.dark += (1 - lit - this.dark) * Math.min(1, dt / 25);
    this.lightHi = Math.max(light, this.lightHi - dt * 0.012);
    this.lightLo = Math.min(light, this.lightLo + dt * 0.012);
    this.contrast += (clamp01((this.lightHi - this.lightLo) * 1.8) - this.contrast) * Math.min(1, dt * 0.3);

    // ---- changes fall on the bar when the show is synchronised
    const bar = Math.floor((beat - barOffset) / 4);
    const newBar = bar !== this.lastBar;
    this.lastBar = bar;
    this.paletteTime += dt;
    const now = this.section === "drop" || p.sync < 0.4 || a.confidence < 0.25;
    if (!this.scene || (this.pendingScene && (now || newBar))) this.change(beat);
    else if (newBar && this.novelty >= 1 && (((bar - Math.floor((this.sectionBeat - barOffset) / 4)) % 4) + 4) % 4 === 0) this.change(beat);
    if (newBar) {
      const every = Math.max(this.quiet > 0.5 ? 8 : 1, Math.round(2 ** (6 - 5 * p.colorRate)));
      if (p.colorRate > 0.02 && ((bar % every) + every) % every === 0) this.colorStep++;
    }
    this.choosePalette(a);
  }

  sceneSection(): SceneSection {
    return this.section === "silence" ? "calm" : this.section;
  }

  change(beat: number, force?: Scene): void {
    this.pendingScene = false;
    const n = force ? { scene: force, recalled: true } : this.rep.next(this.sceneSection(), this.params, this.energy, this.taste, this.rand);
    if (force) this.rep.recent.unshift(force.id);
    this.scene = n.scene;
    this.recalled = n.recalled;
    this.sceneBeat = Math.round(beat);
    this.sceneNo++;
    if (this.params.colorRate > 0.02) this.colorStep++;
  }

  private choosePalette(a: Analyzer): void {
    const p = this.params;
    const free = p.colorVar > 0.7;
    if (p.palette === "custom" && (!free || this.asked !== "custom" || this.custom !== p.colors)) {
      this.asked = "custom";
      this.custom = p.colors;
      if (this.colors !== p.colors) { this.paletteName = "custom"; this.colors = p.colors; this.paletteTime = 0; }
      return;
    }
    // a palette chosen by hand stays; "auto" picks one from the music; with a lot of freedom it keeps changing
    const chosen = p.palette !== this.asked;
    this.asked = p.palette;
    let name = chosen || !this.paletteName ? p.palette : free || p.palette === "auto" ? "auto" : p.palette;
    if (name === "auto") {
      if (!chosen && this.paletteName && (!free || this.sectionTime > 0.05 || this.paletteTime < 45)) return;
      const minor = a.mode() < 0, agg = this.ear[7], calm = this.section === "calm" || this.section === "break";
      const pool = calm ? (minor ? ["ice", "ocean", "ultraviolet"] : ["romantic", "sunset", "ocean"]) : agg > 0.45 ? ["blood", "acid", "inferno", "mono"] : minor ? ["neon", "ultraviolet", "ice"] : ["tropical", "sunset", "gold", "neon"];
      const options = pool.filter((n) => n !== this.paletteName);
      name = options[Math.floor(this.rand() * options.length)] ?? pool[0];
    }
    if (name === this.paletteName) return;
    this.paletteName = name;
    this.paletteTime = 0;
    this.colors = PALETTES[name] ?? PALETTES.mono;
  }
}
