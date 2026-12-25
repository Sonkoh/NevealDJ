/**
 * Show director: remembers everything since the show began and decides what the show needs now. It reads the
 * analyzer (fast) and the ear network (5 Hz), follows the musical section, keeps the long-term state (arc,
 * reserve, fatigue, novelty, contrast, darkness) and chooses scenes, palettes, blackouts and hits.
 */
import type { Foresight } from "./foresight.ts";
import { BOOK, freshStory, storyOf } from "./cues.ts";
import { Accents, compose, type Riff } from "./riff.ts";
import type { Analyzer } from "./analyzer.ts";
import { SECTIONS, type Ear, type Section } from "./ear.ts";
import { mulberry, type TasteNet } from "./nets.ts";
import { Repertoire, evolveScene } from "./scene.ts";
import { CALM_SIDE, PALETTES, type AutoParams, type Moment, type Scene, type SceneSection } from "./types.ts";

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const ARC: [number, number][] = [[0, 0.85], [0.15, 0.88], [0.45, 0.94], [0.6, 0.98], [0.85, 1], [0.93, 0.7], [1, 0.45]];
const MOMENT_ARC: Record<Exclude<Moment, "auto">, number> = { warmup: 0.5, build: 0.75, peak: 1, release: 0.55, closing: 0.35 };

/** certainty of a drop within four bars that turns a break into a build-up */
const SOON = 0.5;
/** and the one that a hit needs to fall with the first bass when no build-up was heard before */
const SURE = 0.45;

export class Director {
  params: AutoParams;
  readonly rep = new Repertoire();
  readonly taste: TasteNet;
  rand: () => number;

  // ---- live show state (since the show started)
  elapsed = 0;
  moment: Exclude<Moment, "auto"> = "warmup";
  section: Section = "calm";
  /** the situation the lights play: the section, unless the scene fader says that the music is slower (or the user moved it) */
  play: Section = "calm";
  /** the scene fader, 0 = still .. 1 = wild: follows the music, or stays where the user puts it */
  heat = 0.4;
  /** strong beats per second, lately */
  private beats = 1.5;
  /** the music is slow whatever the section says: soft drums are not a groove */
  private slow = false;
  /** and the other way round: a full rhythm that the section still calls a break */
  private full = false;
  /** seconds that a build-up born from a calm part has to prove that it is one */
  private proof = 0;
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
  /** how sure the show is of that drop, 0..1 */
  dropP = 0;
  /** what the music is going to do, heard without knowing the song */
  fore: Foresight | null = null;
  /** 0..1 how far the climb to that drop has got */
  rise = 0;
  /** the line where it was waiting for the drop a moment ago, and how sure it was */
  private aim = -99;
  private aimP = 0;
  /** only this many lights are on and travel; 0 = the whole rig plays */
  few = 0;
  /** changes with every such moment: which lights, and how they take turns */
  fewSeed = 0;
  /** beat at which it began */
  fewBeat = 0;
  private fewEnd = 0;
  private fewBase = 2;
  private fewRest = 0;
  scene: Scene | null = null;
  recalled = false;
  sceneBeat = 0;
  /** counts scene changes (the renderer watches it) */
  sceneNo = 0;
  /** sequences of the book already played, by part, newest first */
  private readonly told = new Map<SceneSection, number[]>();
  colors: string[] = ["#ffffff"];
  colorStep = 0;
  paletteName = "";
  paletteTime = 0;
  /** the colours of the song (two), and the ones that wait for its calm parts */
  private duo: string[] = [];
  private hush: string[] = [];
  private hushed = false;
  /** when the colours and the part last agreed: the others wait until the change is a real one */
  private hushAt = 0;
  private barNow = false;
  /** seconds of black while the music is loud: a rhythm that breathes, not a room that has gone out */
  private loudBlack = 0;
  private loudOff = false;
  private guessRest = 0;
  /** there was a silence: what plays now is another song */
  private fresh = false;
  private roam = false;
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
  // ---- claps alone: the drums left but somebody keeps clapping, and the light claps too
  /** 1 on every clap, decays */
  clap = 0;
  /** the claps lead now */
  clapping = false;
  /** changes with every such passage: who answers, and in which colour */
  clapSeed = 0;
  /** claps of this passage */
  clapN = 0;
  // ---- when will the drop come? always on a "1"; every clue votes for a bar line
  /** a roll that keeps doubling its speed, 0..1, and its hits per beat */
  climb = 0;
  rollRate = 0;
  /** 1 when a build-up explodes, down to 0 in eight bars: the show goes mad */
  rage = 0;
  /** where in the phrase of 4 bars the changes of the song fall */
  private phrase = new Float32Array(4);
  private hope = -1;
  private clueAt = -1;
  /** the sentence the lights are playing, and where it began */
  riff: Riff | null = null;
  riffBeat = 0;
  private riffSoft = false;
  /** the light passes slowly from some lights to others: groups that take turns, and beats that each one lasts */
  melt: { seed: number; beat: number; groups: number; turn: number; end: number } | null = null;
  private meltRest = 0;
  /** lights that can take different parts, and how small that makes the rig (0..1) */
  lights = 99;
  compact = 0;
  private readonly accents = new Accents();
  private readonly riffs = new Map<Section, Riff>();
  private lastHope = -99;
  private ripe = 0;
  /** 1 on the first beat after a deliberate cut to black (or when the rhythm comes back in full): the whole rig strikes, and it dies away */
  slam = 0;
  cutting = false;
  private struck = -1;
  private firstBass = true;
  private longAway = 0;
  /** 0..1 the last instant before an expected drop: movement freezes and lights leave, to make it bigger */
  hold = 0;
  private motif: Scene | null = null;
  /** the scene is locked by hand: the director keeps listening, but the lights see this frozen copy of it */
  view: Director | null = null;
  readonly locked: boolean = false;
  private off = 0;
  private hopeEar = -1;
  private hopeRoll = -1;
  private hopeGap = -1;
  private rollStep = 0;
  private rollAt = 0;
  private boLen = 0;
  private peak = 0;
  private lastClap = -99;
  private bassPast = 0;
  private clapWait = 0;
  private kickWait = 0;
  private kickBeat = -99;
  private clapGap = 0;
  private breathRest = 0;
  private breathEnd = 0;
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

  /** freeze the look that is on stage (it keeps beating), or let it go: the next change comes on the next "1" */
  lock(on: boolean): void {
    if (!on) {
      if (this.view) this.pendingScene = true;
      this.view = null;
      return;
    }
    const v = this.view ?? this;
    // everything that is not frozen here (controls, scene, colours) is still read from the director itself
    this.view = Object.assign(Object.create(this) as Director, {
      locked: true, section: v.section, play: v.play, heat: v.heat, sectionBeat: v.sectionBeat, sectionTime: v.sectionTime, quiet: v.quiet, energy: v.energy, ear: v.ear.slice(),
      few: v.few, fewSeed: v.fewSeed, fewBeat: v.fewBeat, riff: v.riff, riffBeat: v.riffBeat, melt: v.melt, rage: Math.min(v.rage, 0.45),
      hit: 0, hold: 0, rise: 0, slam: 0, dropP: 0, blackout: false, climb: 0, rollRate: 0, clap: 0, clapping: false, dropIn: 0, dropSure: false,
    });
  }

  reset(): void {
    this.view = null;
    this.elapsed = 0; this.drops = 0; this.lastDrop = -1e9; this.reserve = 0.5; this.fatigue = 0; this.novelty = 0;
    this.section = this.play = "calm"; this.heat = 0.4; this.beats = 1.5; this.slow = this.full = false; this.sectionTime = 0; this.scene = null; this.rep.recent.length = 0; this.hit = 0; this.blackout = false;
    this.dark = this.params.darkness; this.armed = 0; this.probs.fill(0); this.ear.fill(0); this.paletteTime = 0; this.bo = 0;
    this.planDrop = this.planBreak = this.dropCheck = -1; this.planHole = [-1, -1]; this.planSure = this.planWrong = this.dropSure = false; this.planned = 0;
    this.climb = this.rollRate = this.rage = this.rollStep = this.peak = 0; this.phrase.fill(0); this.riff = this.melt = null; this.meltRest = 0; this.riffs.clear(); this.accents.reset(); this.lastHope = -99; this.ripe = this.hold = 0; this.motif = null; this.hope = this.hopeEar = this.hopeRoll = this.hopeGap = -1;
    this.guessRest = 0; this.fresh = this.hushed = false; this.roam = false; this.hushAt = 0; this.loudBlack = 0; this.loudOff = false;
    this.slam = 0; this.cutting = false; this.rise = this.dropP = this.aimP = 0; this.aim = -99; this.clap = 0; this.clapping = false; this.lastClap = -99; this.few = 0; this.fewRest = 0; this.quiet = 0; this.kickP.fill(0); this.gaps.fill(0); this.breath = 0; this.breathRest = 0; this.built = 0;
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
    // drops are found by `a.drops`, never by the network; and one lasts at least a phrase of eight bars
    const there = a.drops.full, since = a.drops.held;
    if (s === "drop") s = this.section === "drop" ? s : "groove";
    else if (this.section === "drop" && there && this.sectionTime < (32 * 60) / a.bpm && s !== "silence") s = "drop";
    // the bass tells what the network confuses in real music: with it there is no break, and without it no groove
    if (there && since > 2.5 && a.drops.beating && (s === "break" || s === "calm" || (s === "build" && this.probs[best] < 0.75 && this.peak < 0.6))) s = this.section === "drop" ? "drop" : "groove";
    else if (!there && since > 3 && (s === "groove" || s === "drop")) s = this.section === "build" ? "build" : "break";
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

  /** a change of the song at this beat: its place in the phrase */
  private mark(beat: number, off: number, weight: number): void {
    const k = (((Math.round((beat - off) / 4) % 4) + 4) % 4);
    for (let i = 0; i < 4; i++) this.phrase[i] *= 0.75;
    this.phrase[k] += weight;
  }

  /** the bar line where the drop is expected (-1: none in sight) */
  private expect(a: Analyzer, beat: number, off: number): number {
    // the old clues (network, roll, phrase) still say where a hit may be recognised; what is announced and played comes from `fore`
    const clue = this.clues(a, beat, off), f = this.fore;
    if (clue >= 0 && clue - beat < 0.6) this.lastHope = clue;
    this.dropP = clue >= 0 ? 1 : 0;
    if (!f) return clue;
    this.dropP = 0;
    if (this.section === "drop" || this.section === "silence" || f.club < 0.15) return -1;
    // the hole before the drop ends on the next line
    if (this.hopeGap >= 0) { this.dropP = this.built > 4 ? Math.max(0.6, f.dropP) : f.dropP; return Math.ceil((this.hopeGap - off + 0.4) / 4) * 4 + off; }
    if (f.dropAt < 0 || f.dropP < 0.2) return -1;
    this.dropP = f.dropP;
    return Math.round((f.dropAt - off) / 4) * 4 + off;
  }

  private clues(a: Analyzer, beat: number, off: number): number {
    const roll = a.roll, build = this.section === "build", sec = 60 / a.bpm;
    this.climb = roll.climb;
    this.rollRate = roll.rate;
    if (roll.steps !== this.rollStep) {
      // each speed lasts as long as everything that is left: half, a quarter, an eighth of the build-up...
      const at = beat - 1.2, len = at - this.rollAt;
      if (roll.steps >= 2 && len > 2.5 && len < 36) this.hopeRoll = at + Math.max(4, 2 ** Math.round(Math.log2(len)));
      else if (roll.steps < 2) this.hopeRoll = -1;
      this.rollStep = roll.steps;
      this.rollAt = at;
    }
    // the network says "within 4 seconds" about half a second late
    if (this.ear[1] < 0.3) this.hopeEar = -1;
    else if (this.ear[1] > 0.5 && this.hopeEar < 0) this.hopeEar = beat + 3.2 / sec;
    if (this.bo <= 0) this.hopeGap = -1;
    const likely = this.ear[1] > 0.45 || (build && this.climb > 0.55 && this.rollRate >= 4) || this.hopeGap >= 0;
    if (!likely || this.section === "drop" || this.section === "silence") return -1;
    const first = Math.ceil((beat - off - 0.3) / 4);
    let sum = 1e-6, best = -1, top = -1e9;
    for (let i = 0; i < 4; i++) sum += this.phrase[i];
    for (let b = first; b < first + 5; b++) {
      const at = b * 4 + off;
      let v = -0.02 * (b - first) + 1.1 * (this.phrase[((b % 4) + 4) % 4] / sum);
      if (this.hopeEar >= 0) v += 1.3 * Math.exp(-(((at - this.hopeEar) / 3.4) ** 2));
      if (this.hopeRoll >= 0) v += 0.9 * Math.exp(-(((at - this.hopeRoll) / 2.5) ** 2));
      // the hole before the drop ends on the next line
      if (this.hopeGap >= 0 && b === Math.ceil((this.hopeGap - off + 0.4) / 4)) v += 3;
      if (Math.abs(at - this.clueAt) < 0.5) v += 0.15;
      if (v > top) { top = v; best = at; }
    }
    this.clueAt = best;
    return best;
  }

  /** the real drop is known to come a bit later */
  private waiting(beat: number): boolean {
    return this.planSure && this.planDrop - beat > 0.3 && this.planDrop - beat < 12;
  }

  /** act on what the memory announces, exactly on the beat */
  private foresee(dt: number, a: Analyzer, beat: number): void {
    const p = this.params, sec = 60 / a.bpm, left = this.planDrop - beat, dark = p.sync > 0.35 && p.darkness > 0.05 && this.play !== "calm";
    this.planned -= dt;
    this.dropSure = false;
    if (this.dropCheck >= 0 && beat > this.dropCheck + 1.6) {
      // the bass did not come: it was not the same song after all
      if (this.checkBass < 0.5 && this.section === "drop") { this.drops--; this.lastDrop = -1e9; this.hit = 0; this.section = "build"; this.planned = 0; this.planWrong = true; this.planSure = false; }
      this.dropCheck = -1;
    }
    if (!this.planSure || this.signalLost > 3) return; // the hole before a drop can be pure silence
    if (this.planDrop >= 0 && left <= 0 && left > -0.6 && this.section !== "drop") {
      this.armed = 1;
      this.enter("drop", this.planDrop, true);
    } else if (left > 0 && left <= 32 && this.section !== "drop") {
      this.dropSure = true;
      // the last beat before it is dark; more of them when the drums have left, and a whole bar when the music has
      if (left <= this.hush4(a, beat) && dark) this.bo = Math.max(this.bo, left * sec);
    }
    const br = beat - this.planBreak;
    if (this.planBreak >= 0 && br >= 0 && br < 1 && (this.section === "drop" || this.section === "groove")) { this.enter("break", this.planBreak); this.planned = 2.5; this.planBreak = -1; }
    const [h0, h1] = this.planHole;
    if (h0 >= 0 && beat >= h0 - 0.02 && beat < h1 && dark && this.section !== "build" && this.lastKick < h0 - 0.3) this.breath = Math.max(this.breath, (h1 - beat) * sec);
  }

  /** may the show go dark by itself? */
  private canDark(): boolean {
    return this.params.sync > 0.35 && this.params.darkness > 0.05 && this.breathRest <= 0 && (this.play === "groove" || this.play === "drop" || this.play === "build");
  }

  /** the rhythm stopped for a moment: dark until it comes back (at most to the next bar line) */
  private breathe(beats: number, bpm: number): void {
    if (this.breath <= 0) {
      if (!this.canDark()) return;
      this.breathEnd = this.elapsed + (4.2 * 60) / bpm;
    }
    // a silence of a bar is a gesture; longer than that it is only an empty stage
    beats = Math.min(beats, ((this.breathEnd - this.elapsed) * bpm) / 60);
    if (this.breathRest <= 0) this.breathRest = ((16 - 10 * this.params.contrast) * 60) / bpm;
    this.breath = Math.max(this.breath, (beats * 60) / bpm);
  }

  private clapNow(): void {
    if (!this.clapping) { this.clapping = true; this.clapN = 0; this.clapSeed = Math.floor(this.rand() * 2 ** 31); }
    this.clapN++;
    this.clap = 1;
  }

  /** every 10 ms of audio: is the kick that should have sounded on this beat missing? */
  private listen(a: Analyzer, beat: number): void {
    // claps and snares also shake the low band for an instant: it is a kick only if real bass comes with it
    if (a.fired[0]) { this.kickWait = 6; this.kickBeat = beat; }
    let kicked = false;
    if (this.kickWait > 0) {
      this.kickWait--;
      if (a.groups[0] > Math.min(0.5, Math.max(0.3, this.lowOn - 0.45))) { this.kickWait = 0; this.lastKick = this.kickBeat; kicked = true; }
    }
    // a clap: a sharp noise from the middle to the top, without a kick under it nor close to it
    if (a.fired[1] && a.hits[2] > 0.35 && !kicked && beat - this.lastKick > 0.7 && beat - this.lastClap > 0.2) {
      const gap = beat - this.lastClap, on = Math.abs(beat * 2 - Math.round(beat * 2)) < 0.3, slot = Math.round((beat - a.barOffset) * 2) + a.barOffset * 2;
      // in a hole of the rhythm the first one counts; elsewhere they have to come regularly, on the grid
      const steady = on && gap < 4.3 && Math.abs(gap * 2 - Math.round(gap * 2)) < 0.25 && this.clapGap > 0;
      this.lastClap = beat;
      this.clapGap = on ? gap : 0;
      if (this.clapping || this.breath > 0 || this.bo > 0 || (steady && this.bassPast < 0.62)) this.clapNow();
      // right where a kick should be: wait an instant to see that it does not come
      else if (this.kickP[((slot % 8) + 8) % 8] > 0.68) this.clapWait = 4;
    }
    if (kicked) this.clapWait = 0;
    else if (this.clapWait > 0 && --this.clapWait === 0 && a.groups[0] < this.lowOn - 0.1 && this.canDark()) this.clapNow();
    this.bassPast += (a.groups[0] - this.bassPast) * 0.06;
    if (this.clapping && (beat - this.lastKick < 0.3 || beat - this.lastClap > 4.4 || beat < this.lastClap - 1)) this.clapping = false;
    const low = a.groups[0], rel = beat - a.barOffset;
    if (kicked || a.fired[0]) {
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
      // in a drop a loud melody may cover the kick: it is a hole only if the whole music loses strength with it
      const weaker = this.play !== "drop" || a.level < this.prevLevel - 0.03;
      const gone = !kick && weaker && this.kickP[q] > 0.68 && a.confidence > 0.3 && this.lowPk < this.lowOn - 0.1;
      this.gaps[g] += gone ? (1 - this.gaps[g]) * 0.6 : kick ? -0.45 * this.gaps[g] : 0;
      this.kickP[q] += kick ? (1 - this.kickP[q]) * 0.3 : -0.2 * this.kickP[q];
      // on the first beat the whole bar may be empty: half of it dark is enough
      if (gone) this.breathe(i === 0 ? 1.85 : 3.85 - i, a.bpm);
      this.lowPk = 0;
    }
  }

  /** beats of black before a drop: how long depends on what the music leaves empty */
  private hush4(a: Analyzer, beat: number): number {
    if (this.params.darkness < 0.2 || beat - this.lastKick < 1.7 || a.groups[0] > 0.5) return 1;
    return a.level < 0.62 ? 4 : 2;
  }

  private enter(s: Section, beat: number, forced = false): void {
    // the bass that comes back in full after a long time away is a drop, even if nobody saw the build-up
    if (s === "groove" && this.section !== "drop" && this.longAway > (this.firstBass ? 20 : 10) && this.kickAge < 60 && this.elapsed > 15 && this.due() && (!this.fore || this.fore.club > 0.28)) { s = "drop"; this.armed = Math.max(this.armed, 1); }
    // the network notices a change about half a bar late
    if (this.section !== "silence" && s !== "silence") this.mark(s === "drop" ? beat : beat - 2, this.off, s === "drop" ? 2 : 1);
    // still building right after a "drop": it was a false alarm, keep waiting for the real one
    if (s === "build" && this.section === "drop" && this.sectionTime < 4 && this.lastDrop > this.elapsed - 5) { this.drops--; this.lastDrop = -1e9; }
    // from a groove, instead, a "build-up" without strong beats is only the song slowing down
    this.proof = s === "build" && this.section !== "groove" ? 2.5 : 0;
    if (this.section === "silence" && this.sectionTime > 2.5) this.fresh = true;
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
      // after a roll that sped up or a silence it explodes with everything
      const wild = Math.max(this.peak, this.bo > 0 || this.fallAge < 2 ? 1 : 0);
      this.hit = Math.max(0.55 + 0.45 * this.reserve, wild);
      this.rage = Math.max(0.7, wild);
      this.reserve *= 0.35;
      this.bo = 0;
      this.armed = 0;
    }
    if (s === "build") this.armed = 30;
    if (this.params.heat !== null) { const k = clamp01((this.params.heat - 0.15) * 4); this.hit *= k; this.rage *= k; }
    if (this.proof > 0 && this.params.heat === null) this.heat = Math.max(this.heat, 0.35);
    this.slow = this.params.heat === null && this.heard() < 0.2 && this.heat < 0.28;
    this.full = false;
    const was = this.play;
    this.play = this.situation();
    if (s === "groove" && (was === "build" || was === "break" || (was === "calm" && this.bassGone > 3)) && this.kickAge < 60 && this.params.sync > 0.35 && this.params.heat === null && this.heard() > 0.4) this.slam = 1;
    this.restart(beat);
  }

  /**
   * Punctuation: the last beat of a phrase goes black and the next "1" strikes with everything. Every four bars in a drop, every
   * eight in a groove; the smaller one, in the middle, lasts half a beat.
   */
  private punctuate(a: Analyzer, beat: number, barOffset: number): void {
    const p = this.params, drop = this.play === "drop", span = drop ? 16 : 32;
    const on = (drop || (this.play === "groove" && this.heat > 0.4)) && p.sync > 0.35 && p.darkness > 0.05 && p.contrast > 0.2 && this.quiet < 0.3 && a.confidence > 0.25 && !this.clapping && beat - this.sectionBeat > 6 && this.few === 0 && !this.melt;
    const at = (((beat - barOffset) % span) + span) % span, half = at > span / 2 - 0.5 && at < span / 2;
    const cut = on && (at > span - 1 || half);
    if (this.cutting && !cut && on) this.slam = 1;
    this.cutting = cut;
    // and the "1" is struck by everybody together: every bar in a drop, every other one in a strong groove
    const bar = Math.floor((beat - barOffset) / 4), one = bar !== this.struck;
    this.struck = bar;
    if (one && on && !cut && p.darkness < 0.55 && (drop || (this.heat > 0.6 && (bar & 1) === 0))) this.slam = Math.max(this.slam, drop ? 0.9 : 0.65);
  }

  /** another situation: a new scene and new ideas for it */
  private restart(beat: number): void {
    this.pendingScene = true;
    this.few = 0;
    this.riff = this.melt = null;
    this.chooseMelt(Math.round(beat));
    if (!this.melt) this.chooseFew(Math.round(beat), true);
    this.chooseRiff(beat, true);
  }

  /** what the lights should play for this section with the scene fader where it is */
  private situation(): Section {
    const s = this.section, h = this.params.heat;
    if (s === "silence") return s;
    if (h === null) return this.slow ? (s === "break" ? s : "calm") : this.full && (s === "calm" || s === "break") ? "groove" : s;
    // a small margin, so that a hand resting on a limit does not change the scene all the time
    const at = (x: number, up: boolean): boolean => h > x + (up ? -0.02 : 0.02);
    if (!at(0.3, this.play !== "calm" && this.play !== "break")) return s === "break" ? s : "calm";
    return s === "build" ? s : at(0.72, this.play === "drop") ? "drop" : "groove";
  }

  /**
   * How much is really happening in the music, 0..1. The network alone takes a ballad with soft drums for a groove or a
   * build-up; the strong beats per second tell them apart.
   */
  private heard(): number {
    const e = this.ear[2];
    if (this.section === "silence") return 0;
    let h = 0.5 * clamp01((e - 0.25) / 0.6) + 0.5 * clamp01((this.beats - 0.9) / 3);
    if (this.section === "build") h += 0.4 * Math.max(clamp01((this.ear[0] - 0.45) / 0.35) * clamp01((e - 0.42) / 0.08), this.climb, clamp01(((this.fore?.soon ?? 0) - 0.35) / 0.4));
    if (this.sectionTime < this.proof) h = Math.max(h, 0.35);
    if (this.section === "drop") h = Math.max(h, this.rage);
    return clamp01(h);
  }

  /** the scene fader: it follows the music, or the hand of the user */
  private warm(dt: number, beat: number): void {
    const asked = this.params.heat, h = asked ?? this.heard();
    this.heat += (h - this.heat) * Math.min(1, dt / (asked !== null ? 0.12 : h > this.heat ? 0.6 : 0.8));
    this.slow = this.heat < (this.slow ? 0.28 : 0.2);
    // drums that keep hitting after the "break" began: it is no break, and four seconds of still lights would be an age
    const drums = this.beats > 2.4 && this.ear[2] > 0.6 && this.lastKick > this.sectionBeat + 2;
    this.full = this.sectionTime > (drums ? 1.2 : 4) && this.heat > (this.full ? 0.45 : 0.55);
    const was = this.play;
    this.play = this.situation();
    if (this.play !== was && !this.view) this.restart(beat);
  }

  /** should the light flow now from some lights to others? It belongs to the calm music, and to some long grooves */
  private chooseMelt(beat: number): void {
    const p = this.params, s = this.play, soft = s === "calm" || s === "break" || this.quiet > 0.5;
    if (p.melt < 0.01 || this.meltRest > this.elapsed || s === "drop" || s === "build" || s === "silence" || p.darkness < 0.03) return;
    // with a rhythm going it looks like a show that has stopped: only for who asks for a lot of it
    if (!soft && p.melt < 0.85) return;
    if (this.rand() >= p.melt * (soft ? 1.1 : 0.35)) return;
    const seed = Math.floor(this.rand() * 2 ** 31);
    // the darker the show, the fewer the lights that share each moment
    let groups = Math.max(2, Math.min(9, Math.round(1.7 / (1.02 - p.darkness))));
    // with a beat, the round trip lasts whole phrases
    if (!soft) groups = groups < 3 ? 2 : groups < 6 ? 4 : 8;
    // a turn with nobody in it would be a hole
    if (this.lights < 12) groups = Math.max(2, Math.min(groups, this.lights >> 1));
    this.melt = { seed, beat, groups, turn: (soft && groups < 5 ? 8 : 4) * (p.speed < 0.3 ? 2 : 1), end: beat + (soft ? 64 : 32) };
  }

  /** should the lights play a sentence now? It needs a couple of repetitions of the song to know its accents */
  private chooseRiff(beat: number, fresh: boolean): void {
    const p = this.params, s = this.quiet > 0.5 ? "break" : this.sceneSection(), soft = s === "calm" || s === "break";
    this.riff = null;
    this.riffSoft = soft;
    if (this.few > 0 || this.melt || p.riff < 0.01 || p.sync < 0.35 || this.dark > p.darkness + 0.22 + 0.5 * this.compact || (p.darkness < 0.08)) return;
    // the first bars of a drop belong to the explosion
    if ((fresh && !soft) || this.rage > 0.6) return;
    // the looks of the book are the bread; the sentences written on the accents of the song, the spice
    const odds = this.compact > 0.4 || p.inhuman > 0.9 ? (s === "groove" ? 1.25 : s === "drop" ? 1.1 : soft ? 0.8 : 0.9) : s === "groove" ? 0.5 : s === "build" ? 0.15 : 0.35;
    if (p.riff < 0.97 && this.rand() >= p.riff * odds) return;
    const known = s === this.play ? this.riffs.get(s) : undefined;
    this.riff = known && this.rand() < 0.35 + 0.6 * p.repeat ? known : compose(s, this.accents.acc, p.darkness, this.rand);
    if (s === this.play) this.riffs.set(s, this.riff);
    this.riffBeat = beat;
  }

  /** should the show shrink to a couple of travelling beams now? `fresh` = a section begins, else a new phrase */
  private chooseFew(beat: number, fresh: boolean): void {
    const p = this.params, s = this.play;
    if (this.lights < 3) return; // they are few already
    // a show that must stay lit has no room for it, and on average the darkness is still the requested one
    if (this.dark > p.darkness + 0.04 + 0.16 * p.few) return;
    const k = p.few * clamp01((p.darkness - 0.1) * 4) * (p.few > 0.97 ? 1.6 : 1.15);
    const odds = s === "break" || s === "calm" ? 1.5 : s === "build" ? (fresh ? 0.9 : 0) : s === "groove" ? (fresh ? 0.25 : 0.75) * (1 - 0.6 * clamp01((this.heat - 0.4) / 0.4)) : s === "drop" ? (fresh || this.elapsed - this.lastDrop < 24 ? 0 : 0.15) : 0;
    if (k <= 0.01 || this.fewRest > this.elapsed || this.rand() >= k * odds) return;
    const bars = s === "drop" ? 4 : s === "groove" ? 8 : s === "build" ? 16 : 8;
    this.fewBase = 1 + Math.floor(this.rand() * 3.4);
    this.few = this.fewBase;
    this.fewSeed = Math.floor(this.rand() * 2 ** 31);
    this.fewBeat = beat;
    this.fewEnd = beat + bars * 4;
  }

  /**
   * Reflex, every 10 ms of audio: the bass coming back after a build-up is the drop. Reacts in a few hundredths of a
   * second, long before the network can be sure.
   */
  frame(a: Analyzer, beat: number): void {
    this.off = a.barOffset;
    // the first bass of a song is its beginning
    if (a.drops.first) this.firstBass = true;
    else if (a.drops.full && a.drops.held > 8) this.firstBass = false;
    this.beats += ((a.fired[0] ? a.hits[0] : 0) + (a.fired[1] ? a.hits[1] : 0) - this.beats * 0.01) / 1.8;
    this.accents.hear(beat - a.barOffset, a.fired[0] ? a.hits[0] : 0, a.fired[1] ? a.hits[1] : 0);
    this.kickAge = a.fired[0] ? 0 : this.kickAge + 1;
    this.listen(a, beat);
    if (this.dropCheck >= 0 && beat > this.dropCheck - 0.1) this.checkBass = Math.max(this.checkBass, a.groups[0]);
    this.ripe = Math.max(this.ear[1], this.ripe - 0.004);
    // the first bass of a song is its beginning, unless something was really growing before it
    const club = !this.fore || this.fore.club > 0.35 || (this.fore.club > 0.13 && (this.built > 4 || this.peak > 0.6));
    // where it was waiting for it, the first bass is enough: the light falls with the music and not after it
    if (this.hope >= 0 && this.hope - beat < 0.8) { this.aim = this.hope; this.aimP = Math.max(this.dropP, this.aim === this.hope ? this.aimP : 0); }
    else if (beat - this.aim > 1) this.aimP = 0;
    if (this.aimP > (this.section === "build" && this.built > 4 ? 0.3 : SURE) && a.drops.full && Math.abs(beat - this.aim) < 0.3 && this.kickAge < 6 && a.groups[0] > 0.7 && a.level > 0.6 && this.bassGone > 0.6 && this.section !== "drop" && this.elapsed - this.lastDrop > 6 && !this.waiting(beat)) { this.aimP = 0; this.armed = 1; this.enter("drop", beat, true); }
    if (club && a.drops.fired && (!a.drops.first || this.built > 4 || this.peak > 0.6) && !this.waiting(beat) && this.elapsed - this.lastDrop > 6) { this.armed = 1; this.enter("drop", beat, true); }
    // some build-ups keep the kick until the end, so the bass is never away for long: there a roll that sped up, or a
    // hole after a real build-up, and the bass in full on the expected "1"
    const near = beat - this.lastHope > -0.2 && beat - this.lastHope < 0.62;
    const after = this.fallAge < 0.4 && a.drops.full && a.level > 0.55;
    const strong = this.kickAge < 9 && a.level > 0.7 && a.groups[0] > 0.7 && (this.peak > 0.6 || this.fallAge < 2.5);
    if (club && this.section === "build" && this.built > 3 && this.bassGone > 0.35 && (after || strong) && this.ripe > 0.6 && near && this.due() && this.elapsed - this.lastDrop > 6 && !this.waiting(beat)) {
      this.armed = 1;
      this.enter("drop", beat, true);
    }
    // the same, but a silence starts it again: what comes after it is another song
    this.longAway = a.silent ? 0 : a.groups[0] < 0.5 ? this.longAway + 0.01 : Math.max(0, this.longAway - 0.03);
    if (a.groups[0] < 0.5) { this.bassGone += 0.01; return; }
    // single kicks of the build-up do not reset the count at once
    this.bassGone = Math.max(0, this.bassGone - 0.03);
  }

  /** the operator asks for a hit now */
  forceDrop(beat: number): void {
    this.armed = 1;
    this.enter("drop", beat, true);
    this.hit = this.rage = 1;
    if (this.view) this.view.hit = 1;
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

    // a long break with no build-up can also end in a drop
    if (this.section === "break" && this.sectionTime > 6) this.armed = Math.max(this.armed, 4);

    if (this.section === "build") this.built += dt;
    else if (this.section === "calm" || this.section === "groove") this.built = Math.max(0, this.built - dt * 0.5);

    this.hope = this.expect(a, beat, barOffset);
    this.peak = Math.max(this.peak - dt * 0.12, this.climb);
    const beats = (dt * a.bpm) / 60;
    // the hit goes in some bars, but the whole first phrase of the drop keeps its strength
    if (this.section === "drop" && this.rage > 0 && beat - this.sectionBeat < 31 && a.drops.full) this.rage = Math.max(Math.min(this.rage, p.darkness < 0.55 ? 0.68 : 0.5), this.rage - beats / 20);
    else this.rage = Math.max(0, this.rage - beats / 20);
    // the build-up grows as far as the drop is near and sure
    const near = Math.max(this.dropIn > 0 ? (this.dropSure ? 1 : this.dropP) * clamp01(1.1 - this.dropIn / 32) : 0, 0.8 * (this.fore?.soon ?? 0));
    this.rise += (near - this.rise) * Math.min(1, dt / 0.7);
    // a roll that speeds up without a groove under it is a build-up, whatever the network thinks
    if (this.climb > 0.7 && this.rollRate >= 4 && (this.section === "break" || this.section === "calm" || (this.section === "groove" && beat - this.lastKick > 4)) && this.sectionTime > 3 && !a.silent) this.enter("build", beat);

    // it feels a drop coming: the show starts to climb, whatever the part is called
    if (this.fore && this.fore.soon > SOON && (this.section === "break" || this.section === "calm") && this.sectionTime > 2 && !a.drops.full && !a.silent) this.enter("build", beat);

    // darkness right before the drop: when the music opens a gap, or when the drop is a beat away
    this.foresee(dt, a, beat);
    const falling = this.prevLevel - a.level;
    this.prevLevel += (a.level - this.prevLevel) * Math.min(1, dt * 2.5);
    this.boRest -= dt;
    this.fallAge = falling > 0.22 || a.level < 0.4 ? 0 : this.fallAge + dt;
    if (this.armed > 0 && this.play === "build" && falling > 0.22 && this.bo <= 0 && this.boRest <= 0 && p.sync > 0.35 && p.darkness > 0.05) {
      this.bo = Math.min(2.2, (4 * 60) / a.bpm) * (0.4 + 0.6 * Math.min(1, p.darkness * 1.6));
      this.boRest = 12;
      this.boLen = 0;
      this.hopeGap = beat;
    }
    // nobody has told it, but the drop is felt a moment away and the drums have left: black, once
    this.guessRest -= dt;
    if (!this.planSure && this.guessRest <= 0 && this.play === "build" && this.dropIn > 0 && this.dropP > 0.55 && p.sync > 0.35 && p.darkness > 0.05) {
      const n = Math.min(2, this.hush4(a, beat));
      if (n > 1 && this.dropIn <= n) { this.bo = Math.max(this.bo, (this.dropIn * 60) / a.bpm); this.guessRest = 12; }
    }
    this.loudBlack = this.breath > 0 && a.level > 0.75 && !this.planSure ? this.loudBlack + dt : Math.max(0, this.loudBlack - dt * 0.3);
    // (once stopped, it stays so for a while: cutting it in pieces would be a flicker)
    this.loudOff = this.loudBlack > (this.loudOff ? 0.4 : 0.9);
    if (this.loudOff) this.breath = 0;
    this.bo -= dt;
    // as long as the hole lasts, and no more
    if (this.boLen >= 0 && this.section === "build") {
      this.boLen += dt;
      if (this.bo < 0.06 && this.boLen < 2.6 && a.level < this.prevLevel + 0.04 && a.groups[0] < 0.45 && this.hopeGap >= 0) this.bo = 0.06;
      if (this.bo <= 0) this.boLen = -1;
    }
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
    const sure = this.dropIn > 0 && this.play === "build" && (this.dropSure || (this.fore ? this.dropP > 0.5 : this.peak > 0.6 || this.ear[1] > 0.8));
    this.hold = sure ? clamp01((3 - this.dropIn) / 1.5) : 0;
    this.clap *= Math.exp(-dt * 7);
    if (this.clap < 0.02) this.clap = 0;
    this.slam *= Math.exp((-dt * a.bpm) / 60 / 0.55);
    if (this.slam < 0.03) this.slam = 0;
    this.punctuate(a, beat, barOffset);
    this.blackout = this.bo > 0 || this.breath > 0 || this.cutting;
    this.hit *= Math.exp(-dt * (1.6 - 0.6 * this.rage));

    // calm by section, or because the drums and the bass left before the network has noticed
    const rest = this.section === "calm" || this.section === "silence" ? 1 : this.section === "break" ? 0.85 : this.section !== "build" && beat - this.lastKick > 6 && a.groups[0] < 0.5 ? 0.7 : 0;
    this.warm(dt, beat);
    const still = p.heat !== null ? clamp01((0.42 - this.heat) / 0.27) : this.play === "groove" && this.full ? 0 : Math.max(rest, clamp01((0.3 - this.heat) / 0.12));
    this.quiet += (still - this.quiet) * Math.min(1, dt / (still > this.quiet ? 0.7 : 0.08));

    // ---- expected drop: next bar line that fits the network's "drop within 4 s"
    const known = this.planDrop - beat;
    if (this.planDrop >= 0 && known > 0 && (this.dropSure || (known <= 16 && this.section === "build"))) this.dropIn = known;
    else if (this.hope >= 0) {
      this.dropIn = Math.max(0.01, this.hope - beat);
    } else this.dropIn = 0;

    // the top of the fader is madness, for as long as the hand keeps it there
    if (p.heat !== null) this.rage = Math.max(this.rage, 0.45 * clamp01((this.heat - 0.85) / 0.15));

    // ---- energy of the show
    const music = this.section === "silence" ? 0.08 : clamp01(this.ear[2] * 0.75 + a.level * 0.25);
    this.music += (music - this.music) * Math.min(1, dt * (this.section === "drop" ? 6 : 1.2));
    const kick = this.play === "drop" ? 0.15 * (0.5 + this.reserve) : 0;
    const e = clamp01((0.12 + 0.88 * p.intensity) * (0.4 + 0.6 * this.arc) * (0.18 + 0.95 * (p.heat ?? this.music)) + kick - this.fatigue * 0.18);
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
    const newBar = this.barNow = bar !== this.lastBar;
    this.lastBar = bar;
    this.paletteTime += dt;
    if (this.view && this.scene) {
      this.view.hit *= Math.exp(-dt * 1.6);
      if (p.palette !== this.asked || (p.palette === "custom" && this.custom !== p.colors)) this.choosePalette(a);
      return;
    }
    const now = this.play === "drop" || p.sync < 0.4 || a.confidence < 0.25;
    if (!this.scene || (this.pendingScene && (now || newBar))) this.change(beat);
    // the second phrase of a drop keeps its figure and changes a single thing; so do most long grooves
    else if (newBar && (this.play === "drop" || this.play === "groove") && this.params.repeat < 0.97 && bar > Math.floor((this.sceneBeat - barOffset) / 4) && (bar - Math.round((this.sectionBeat - barOffset) / 4)) % (this.play === "drop" ? 8 : 16) === 0 && this.rand() < 0.8) this.evolve(beat);
    else if (newBar && this.novelty >= 1 && (((bar - Math.floor((this.sectionBeat - barOffset) / 4)) % 4) + 4) % 4 === 0) this.change(beat);
    // an idea is given eight bars to be understood: a new one only at the next phrase
    const phrase = newBar && (((bar - Math.round((this.sectionBeat - barOffset) / 4)) % 8) + 8) % 8 === 0;
    if (this.melt) {
      if (newBar && (beat >= this.melt.end - 0.5 || (p.melt < 0.85 && this.quiet < 0.3 && this.play !== "calm" && this.play !== "break"))) { this.melt = null; this.meltRest = this.elapsed + 10; }
    } else if (phrase && this.few === 0 && !this.riff) this.chooseMelt(Math.floor((beat - barOffset) / 4) * 4 + barOffset);
    if (this.melt) this.few = 0;
    else if (this.few > 0) {
      // a build-up gathers lights as the tension grows
      if (this.play === "build") {
        const q = Math.max(0, (this.ear[0] - 0.45) / 0.4);
        this.few = q >= 1 || this.dropSure && this.dropIn < 8 ? 0 : this.fewBase + Math.round(q * 5);
      }
      if (this.few === 0 || (newBar && (beat >= this.fewEnd - 0.5 || this.dark > p.darkness + 0.08 + 0.16 * p.few))) { this.few = 0; this.fewRest = this.elapsed + (this.play === "break" || this.play === "calm" ? 6 : 14) * (1.6 - p.few); }
    } else if (phrase) this.chooseFew(Math.floor((beat - barOffset) / 4) * 4 + barOffset, false);
    if (this.few > 0) this.riff = null;
    else if (newBar) {
      const n = bar - Math.round((this.sectionBeat - barOffset) / 4);
      // a sentence is said four or eight times; then another one, or something else
      if (this.riffSoft !== this.quiet > 0.5 && this.play === "groove") this.chooseRiff(beat, false); // the drums left, or came back
      else if (this.riff ? (beat - this.riffBeat > 124 || (this.play === "build" && this.hold > 0)) : n > 0 && n % 8 === 0) this.chooseRiff(beat, false);
    }
    // in the explosion a new pair of colours every two bars
    if (this.rage > 0.5 && p.colorRate > 0.02 && p.sync > 0.4 && Math.floor((beat - barOffset) / 8) !== Math.floor((beat - barOffset - (dt * a.bpm) / 60) / 8)) this.colorStep++;
    if (newBar) {
      const every = Math.max(this.quiet > 0.5 ? 8 : 1, 2 ** Math.round(5.5 - 4.5 * p.colorRate));
      if (p.colorRate > 0.02 && ((bar % every) + every) % every === 0) this.colorStep++;
    }
    this.choosePalette(a);
  }

  sceneSection(): SceneSection {
    return this.play === "silence" ? "calm" : this.play;
  }

  /** same scene, one dimension different: the show develops instead of jumping around */
  private evolve(beat: number): void {
    if (!this.scene) return;
    this.scene = evolveScene(this.scene, this.params, this.rand);
    this.sceneBeat = Math.round(beat);
    this.sceneNo++;
  }

  /** a new scene tells another story than the last ones of its part (all the sequences pass before one comes back) */
  private tell(): void {
    const s = this.scene;
    if (!s) return;
    const old = this.told.get(s.section) ?? [], now = this.params.repeat > 0.9 || s.pinned ? storyOf(s) : freshStory(s.section, storyOf(s), old);
    if (now !== storyOf(s)) this.scene = { ...s, story: now };
    this.told.set(s.section, [now, ...old].slice(0, BOOK[s.section].length - 1));
  }

  change(beat: number, force?: Scene): void {
    this.pendingScene = false;
    const p = this.params;
    if (this.view) {
      // another scene asked by hand: the new one is the locked one
      this.few = 0; this.riff = this.melt = null; this.view = null;
      this.change(beat, force);
      this.lock(true);
      return;
    }
    // the figure of the first drop is the signature of the night: it comes back changed in one thing
    if (!force && this.play === "drop" && this.motif && p.repeat > 0.15 && p.repeat < 0.97 && this.rand() < 0.35 + 0.4 * p.repeat) {
      this.scene = this.motif;
      this.recalled = true;
      if (p.colorRate > 0.02) this.colorStep++;
      this.evolve(beat);
      this.tell();
      return;
    }
    const n = force ? { scene: force, recalled: true } : this.rep.next(this.sceneSection(), this.params, this.energy, this.taste, this.rand);
    if (force) this.rep.recent.unshift(force.id);
    this.scene = n.scene;
    this.recalled = n.recalled;
    if (force) this.told.set(n.scene.section, [storyOf(n.scene)]); else this.tell();
    if (this.play === "drop" && !this.motif) this.motif = n.scene;
    this.sceneBeat = Math.round(beat);
    this.sceneNo++;
    if (this.params.colorRate > 0.02) this.colorStep++;
  }

  private choosePalette(a: Analyzer): void {
    const p = this.params;
    // (AUTO moves this control: around the limit the colours must not come and go)
    const free = this.roam = p.colorVar > 0.7 || (this.roam && p.colorVar > 0.5 && p.palette === this.asked);
    if (p.palette === "custom" && (!free || this.asked !== "custom" || this.custom !== p.colors)) {
      this.asked = "custom";
      this.custom = p.colors;
      this.duo = this.hush = p.colors;
      if (this.colors !== p.colors) { this.paletteName = "custom"; this.colors = p.colors; this.paletteTime = 0; }
      return;
    }
    // a palette chosen by hand stays; "auto" picks one from the music; with a lot of freedom it keeps changing
    const chosen = p.palette !== this.asked;
    this.asked = p.palette;
    let name = chosen || !this.paletteName ? p.palette : free || p.palette === "auto" ? "auto" : p.palette;
    if (name === "auto") {
      if (!chosen && this.paletteName && (!free || this.sectionTime > 0.05 || this.paletteTime < (this.fresh ? 20 : p.colorVar > 0.985 ? 45 : 150) || (p.colorVar <= 0.985 && (this.play === "build" || this.play === "drop")))) { this.dress(); return; }
      this.fresh = false;
      const minor = a.mode() < 0, agg = this.ear[7], calm = this.section === "calm" || this.section === "break";
      const pool = this.moment === "release" || this.moment === "closing" ? ["gold", "romantic", "sunset"] : calm ? (minor ? ["ultraviolet", "ice", "ocean"] : ["romantic", "sunset", "ocean"]) : agg > 0.45 ? ["blood", "acid", "inferno", "mono"] : minor ? ["neon", "ultraviolet", "ice"] : ["tropical", "sunset", "gold", "neon"];
      const options = pool.filter((n) => n !== this.paletteName);
      name = options[Math.floor(this.rand() * options.length)] ?? pool[0];
    }
    if (name === this.paletteName) { this.dress(); return; }
    this.paletteName = name;
    this.paletteTime = 0;
    // two colours tell the song. The third one waits for the calm: its own one if the palette was chosen by hand, the
    // opposite one if the program chooses
    const c = PALETTES[name] ?? PALETTES.mono;
    this.duo = c.slice(0, 2);
    this.hush = free || p.palette === "auto" ? CALM_SIDE[name] ?? c.slice(1) : [c[2] ?? c[0], c[0]];
    this.dress();
  }

  /** calm parts wear their own colour, and a build-up that comes out of one keeps it: the drop brings the others back */
  private dress(): void {
    const s = this.play;
    const want = s === "calm" || s === "break" ? true : s === "groove" || s === "drop" ? false : this.hushed;
    if (want === this.hushed) this.hushAt = this.elapsed;
    else if (s === "drop" || (this.barNow && this.elapsed - this.hushAt > 3)) this.hushed = want;
    const c = this.hushed ? this.hush : this.duo;
    if (c.length && this.paletteName !== "custom") this.colors = c;
  }
}
