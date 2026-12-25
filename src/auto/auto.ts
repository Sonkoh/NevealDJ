/**
 * Autoshow core: audio in, light out. Runs inside the engine worker (steady timing, not affected by the UI) as the
 * base layer of the engine, so cues and the programmer always win over it.
 */
import type { PatchLayout } from "../core/layout.ts";
import type { Fixture } from "../show/types.ts";
import { Analyzer } from "./analyzer.ts";
import { Director } from "./director.ts";
import { Pilot } from "./pilot.ts";
import { Ear } from "./ear.ts";
import { Foresight, pack, RAW } from "./foresight.ts";
import { KICK, SongMemory } from "./memory.ts";
import { TasteNet } from "./nets.ts";
import { Renderer, type Venue } from "./renderer.ts";
import { buildRig } from "./rig.ts";
import { Still } from "./still.ts";
import { Advisor } from "./suggest.ts";
import { KNOBS, SHOW_TYPES, type AutoParams, type AutoReport, type Knob, type Scene, type ShowType, type SuggestionId } from "./types.ts";

export type AutoMsg =
  | { t: "auto.params"; params: AutoParams }
  /** repertoire and learned taste of the show file, and where performer and audience are */
  | { t: "auto.load"; scenes: Scene[]; taste?: number[] }
  | { t: "auto.scenes"; scenes: Scene[] }
  | { t: "auto.venue"; venue: Venue | null }
  | { t: "auto.run"; on: boolean }
  | { t: "auto.audio"; rate: number; analog?: boolean; port?: MessagePort }
  | { t: "auto.pcm"; pcm: Float32Array }
  | { t: "auto.noaudio" }
  | { t: "auto.cmd"; cmd: "next" | "hit" | "like" | "dislike" | "restart" | "one" | "lock" | "unlock" | "pause" | "resume" }
  | { t: "auto.scene"; id: string }
  /** everything learned about the music is erased */
  | { t: "auto.forget" }
  | { t: "auto.answer"; id: SuggestionId; accepted: boolean };

const HIST = 120;

export class AutoShow {
  readonly director: Director;
  readonly advisor = new Advisor();
  analyzer: Analyzer;
  readonly ear = new Ear();
  /** hears what is coming in a song that was never heard */
  foresight = new Foresight();
  private readonly raw = new Float32Array(RAW);
  private dropped = false;
  readonly memory = new SongMemory();
  renderer: Renderer | null = null;
  running = false;
  /** scenes or taste changed and the main thread should save them */
  onScenes: (scenes: Scene[], taste: number[]) => void = () => {};
  /** tempo for the rest of the engine (cue effects follow the music too) */
  onTempo: (bpm: number, beat: number) => void = () => {};

  private venue: Venue | null = null;
  private fixtures: Fixture[] = [];
  private mix = 0;
  private beat = 0;
  private lastFeed = -1;
  private slow = 0;
  private hist = new Float32Array(HIST * 3);
  private lastTempo = 0;
  private hits: [number, number, number] = [0, 0, 0];
  private seen = false;
  private kicks = new Uint8Array(4);
  private bassTop = 0;
  private quietFor = 0;
  /** the controls as the user left them; the director gets them after AUTO */
  private asked: AutoParams;
  private readonly pilot = new Pilot();
  private pilotT = 0;
  /** the kind of music that sounds, once it is clear, and how far it takes each control from where the user left it */
  private kind: ShowType | null = null;
  private lively = 0.5;
  private kindNew: ShowType | null = null;
  private kindFor = 0;
  private readonly shift: Partial<Record<Knob, number>> = {};
  /** the lights are still while the music or the concert is paused */
  private readonly still = new Still();

  constructor(params: AutoParams, seed = (Math.random() * 2 ** 31) | 0) {
    this.asked = params;
    this.director = new Director(params, new TasteNet(), seed);
    this.analyzer = new Analyzer(48000);
    this.director.fore = this.foresight;
    this.prior();
  }

  private prior(): void {
    this.analyzer.tempoPrior = SHOW_TYPES[this.director.params.type].bpm;
  }

  patch(layout: PatchLayout, fixtures: Fixture[]): void {
    this.fixtures = fixtures;
    const rig = buildRig(layout, fixtures);
    this.renderer = new Renderer(rig, this.venue ?? this.guessVenue());
  }

  private guessVenue(): Venue {
    let x = 0, z = -Infinity, n = 0;
    for (const f of this.fixtures) { x += f.transform.position[0]; z = Math.max(z, f.transform.position[2]); n++; }
    if (!n) return { stage: [0, 2.6, -4], crowd: [0, 1.7, 8] };
    return { stage: [x / n, 2.6, z - 3], crowd: [x / n, 1.7, z + 9] };
  }

  handle(m: AutoMsg): void {
    const d = this.director;
    switch (m.t) {
      case "auto.params": {
        const type = d.params.type;
        this.asked = m.params;
        d.params = this.running ? this.pilot.apply(this.centre()) : m.params;
        if (type !== m.params.type) this.prior();
        break;
      }
      case "auto.load":
        d.rep.scenes = m.scenes.map((s) => ({ ...s }));
        d.rep.recent = [];
        d.scene = null;
        d.taste.w.set(new TasteNet(m.taste).w);
        d.taste.samples = 0;
        break;
      case "auto.scenes":
        d.rep.scenes = m.scenes.map((s) => ({ ...s, used: d.rep.scenes.find((k) => k.id === s.id)?.used ?? s.used }));
        break;
      case "auto.venue":
        this.venue = m.venue;
        if (this.renderer) this.renderer.venue = this.venue ?? this.guessVenue();
        break;
      case "auto.run":
        if (m.on && !this.running) {
          d.reset();
          this.advisor.reset();
          this.hist.fill(0);
          this.renderer?.clear();
          this.pilot.reset();
          this.kind = this.kindNew = null;
          for (const k of KNOBS) this.shift[k] = 0;
        }
        this.running = m.on;
        if (m.on) this.still.drop();
        else this.still.hold(false);
        if (!m.on) d.params = this.asked;
        break;
      case "auto.audio":
        this.memory.stop();
        this.analyzer = new Analyzer(m.rate);
        this.analyzer.analog = !!m.analog;
        this.ear.reset();
        this.foresight = d.fore = new Foresight();
        this.prior();
        this.seen = false;
        this.lastFeed = -1;
        if (m.port) m.port.onmessage = (e: MessageEvent<Float32Array>) => this.feed(e.data, performance.now() / 1000);
        break;
      case "auto.pcm":
        this.feed(m.pcm, performance.now() / 1000);
        break;
      case "auto.noaudio":
        this.memory.stop();
        this.unplan();
        this.analyzer = new Analyzer(48000);
        this.ear.reset();
        this.foresight = d.fore = new Foresight();
        this.prior();
        this.seen = false;
        this.lastFeed = -1;
        break;
      case "auto.forget":
        this.memory.clear();
        this.unplan();
        break;
      case "auto.answer":
        this.advisor.answer(m.id, m.accepted);
        break;
      case "auto.scene": {
        const s = d.rep.scenes.find((k) => k.id === m.id);
        if (s) d.change(this.beat, s);
        break;
      }
      case "auto.cmd":
        if (m.cmd === "one") this.setOne();
        else if (m.cmd === "lock" || m.cmd === "unlock") d.lock(m.cmd === "lock" && this.running);
        else if (m.cmd === "pause" || m.cmd === "resume") this.still.hold(m.cmd === "pause" && this.running);
        else if (m.cmd === "hit") { this.still.drop(); d.forceDrop(this.beat); } // also a way to come back from a pause
        else if (m.cmd === "restart") { d.reset(); this.advisor.reset(); this.hist.fill(0); }
        else {
          if (m.cmd !== "next" && d.scene) {
            d.taste.learn(d.scene, d.energy, m.cmd === "like" ? 1 : -1);
            if (m.cmd === "like") {
              const known = d.rep.scenes.find((k) => k.id === d.scene!.id);
              if (known) known.pinned = true;
              else d.rep.remember({ ...d.scene, pinned: true });
            } else {
              const id = d.scene.id;
              d.rep.scenes = d.rep.scenes.filter((k) => k.id !== id || k.pinned);
            }
            d.rep.dirty = true;
          } else if (d.scene) d.taste.learn(d.scene, d.energy, -0.3, 1); // skipping is a mild "no"
          if (m.cmd !== "like") d.change(this.beat);
        }
    }
  }

  /** mono PCM as it arrives; `now` = clock of `render` */
  feed(pcm: Float32Array, now: number): void {
    const a = this.analyzer;
    this.seen = true;
    a.push(pcm, () => {
      for (let i = 0; i < 3; i++) if (a.hits[i] > this.hits[i]) this.hits[i] = a.hits[i];
      const before = this.director.section;
      if (a.groups[0] > this.bassTop) this.bassTop = a.groups[0];
      if (a.fired[0]) this.kicks[Math.round(a.beatPos * 2) & 3] = 1;
      if (a.halfReady) this.half();
      if (this.running) this.director.frame(a, a.beatPos);
      if (a.drops.fired) this.dropped = true;
      if (a.featuresReady) {
        this.ear.run(a.features);
        pack(a, this.ear, this.dropped, this.raw);
        this.dropped = false;
        this.foresight.hear(this.raw);
      }
      if (a.featuresReady) this.director.hear(this.ear, a, a.beatPos);
      this.boundary(before);
    });
    this.lastFeed = now;
  }

  private unplan(): void {
    const d = this.director;
    d.planDrop = d.planBreak = -1; d.planHole = [-1, -1]; d.planSure = false;
  }

  /** half a beat ended: remember it, find it in the memory and look ahead */
  private half(): void {
    const a = this.analyzer, d = this.director, m = this.memory, slot = a.lastHalf - 1, k = slot & 3;
    const kick = this.kicks[k], bass = Math.round(this.bassTop * 15);
    this.kicks[k] = 0;
    this.bassTop = 0;
    this.quietFor = a.silent ? this.quietFor + 1 : 0;
    if (this.quietFor > 16 || !d.params.learn) {
      if (this.quietFor === 17 || !d.params.learn) m.stop();
      this.unplan();
      return;
    }
    if (d.planWrong) { d.planWrong = false; m.doubt(); }
    let sec = 0;
    for (let i = 1; i < 6; i++) if (this.ear.sections[i] > this.ear.sections[sec]) sec = i;
    const pos = (((slot - a.barOffset * 2) % 8) + 8) % 8, was = m.sure;
    m.step(m.print(a.bar.lastTone, a.bar.lastBand), sec | (kick ? KICK : 0) | (bass << 4), pos, a.time > 4, a.silent);
    if (m.sure && !m.own && (!was || slot % 16 === 0)) {
      const b = m.barNow();
      if (b >= 0) a.setBar((slot - b) / 2, 24); // stays while the song is known
    }
    if (m.at < 0 || (!m.sure && !m.own)) { this.unplan(); return; }
    // counted from the running half beat, also when the bar has just moved
    const now = a.lastHalf / 2, drop = m.next("drop"), hole = m.next("hole", 8), rest = m.next("break", 16);
    d.planSure = m.sure && !m.own;
    d.planDrop = drop ? now + drop.in / 2 : -1;
    d.planBreak = d.planSure && rest ? now + rest.in / 2 : -1;
    d.planHole = d.planSure && hole ? [now + hole.in / 2, now + hole.to / 2] : [-1, -1];
  }

  /** the operator pressed "this is the 1": the nearest beat to what sounds now. It is remembered with the song */
  private setOne(): void {
    const a = this.analyzer, beat = this.beat + (this.director.params.latency / 1000) * (a.bpm / 60);
    // people press a little late or early: the nearest half beat only when it is clearly there
    const near = Math.round(beat), at = Math.abs(beat - near) < 0.36 ? near : Math.round(beat * 2) / 2;
    a.setBar(at, 256);
    this.memory.teachBar((((a.lastHalf - 1 - a.barOffset * 2) % 8) + 8) % 8);
  }

  /** a drop always lands on the first beat of a bar */
  private boundary(before: string): void {
    const d = this.director;
    if (d.section === "drop" && before !== "drop" && this.analyzer.confidence > 0.2) {
      // a known song keeps its own bar, and a very clear one is not moved by a hit in the wrong place
      d.sectionBeat = (this.memory.sure && !this.memory.own) || this.analyzer.bar.certainty > 0.9 ? Math.round(this.analyzer.beatPos) : this.analyzer.markBoundary();
    }
  }

  /** what is this? club music by its tempo; the rest, by how calm it is. Null while it is not clear */
  private hearKind(): ShowType | null {
    const f = this.foresight, a = this.analyzer, own = this.asked.type;
    if (a.time < 20 || a.silent) return this.kind;
    if (f.club < 0.4) return this.lively < (this.kind === "lounge" ? 0.55 : 0.45) ? "lounge" : "concert";
    if (f.club < 0.6 || a.confidence < 0.3) return this.kind;
    if (a.bpm > 155) return "dnb";
    // half of a drum & bass tempo or real hip hop: the tempo alone cannot tell, so the show stays as it was chosen
    if (a.bpm > 80 && a.bpm < 91) return own;
    if (a.bpm < 112) return "urban";
    if (own === "house" || own === "festival" || own === "techno") return own;
    return a.bpm > 137 ? "techno" : "house";
  }

  /** the show moves slowly to what that music asks for */
  private follow(dt: number): void {
    // how lively it is by itself, not against the rest of the song: a ballad about 0.2, a cumbia 1
    const e = this.director.ear, up = Math.max(0, Math.min(1, (0.5 * e[4] + 0.5 * e[2] + 0.3 * e[7] - 0.5) / 0.3));
    this.lively += (up - this.lively) * Math.min(1, dt / (this.analyzer.time < 20 ? 5 : 12));
    const now = this.hearKind();
    if (now !== this.kindNew) { this.kindNew = now; this.kindFor = 0; } else this.kindFor += dt;
    if (this.kindFor > 5) this.kind = now;
    // the more it is a song and not club music, the more it goes to something between a lounge and a concert
    const song = this.analyzer.time < 20 ? 0 : Math.max(0, Math.min(1, (0.55 - this.foresight.club) / 0.25));
    const club = this.kind && this.kind !== "lounge" && this.kind !== "concert" && this.kind !== this.asked.type ? SHOW_TYPES[this.kind] : null;
    for (const k of KNOBS) {
      const own = this.asked[k], a = SHOW_TYPES.lounge[k] ?? own, b = SHOW_TYPES.concert[k] ?? own;
      const want = 0.85 * (song * (a + (b - a) * this.lively - own) + (1 - song) * ((club?.[k] ?? own) - own));
      this.shift[k] = (this.shift[k] ?? 0) + (want - (this.shift[k] ?? 0)) * Math.min(1, dt / 5);
    }
  }

  /** the controls of the user, moved to the kind of music (only with AUTO; what the user has taken, or switched off, stays) */
  private centre(): AutoParams {
    const p = this.asked;
    if (!p.auto) return p;
    const out = { ...p };
    for (const k of KNOBS) if (!p.mine.includes(k) && p[k] >= 0.005) out[k] = Math.max(0.005, Math.min(1, p[k] + (this.shift[k] ?? 0)));
    return out;
  }

  get active(): boolean {
    return this.running || this.mix > 0.001;
  }

  render(out: Float32Array, now: number, dt: number): void {
    const a = this.analyzer, d = this.director, r = this.renderer;
    // audio stopped arriving: treat as silence
    const dead = this.lastFeed < 0 || now - this.lastFeed > 0.6;
    if (dead) { a.silent = true; a.level *= 0.95; a.hits.fill(0); a.fired.fill(0); a.groups.fill(0); }
    // the beat is predicted between audio blocks and shifted by the latency of the PA
    const target = a.beatPos + (dead ? 0 : Math.min(0.12, now - this.lastFeed) * (a.bpm / 60)) - (d.params.latency / 1000) * (a.bpm / 60);
    if (dead) this.beat += (dt * a.bpm) / 60;
    else {
      this.beat += (dt * a.bpm) / 60;
      const err = target - this.beat;
      this.beat += Math.abs(err) > 0.35 ? err : err * Math.min(1, dt * 9);
    }
    this.mix = Math.max(0, Math.min(1, this.mix + (this.running ? dt * 1.5 : -dt * 1.5)));
    this.pilotT += dt;
    if (this.running && this.asked.auto && this.pilotT >= 0.1) {
      // in silence, and with the scene locked, the hands stay still
      if (!a.silent && !d.view && !this.still.held) {
        const e = d.ear;
        this.pilot.hear(this.pilotT, { tension: e[0], energy: e[2], robotic: e[3], rhythmic: e[4], melodic: e[5], vocal: e[6], aggressive: e[7], calm: d.quiet });
        this.follow(this.pilotT);
        d.params = this.pilot.apply(this.centre());
      }
      this.pilotT = 0;
    }
    if (this.running && r) {
      d.tick(dt, a, this.beat, a.barOffset, r.lit, r.light);
    }
    if (this.active && r) {
      const mix = this.mix * this.mix;
      // in a pause time stops for the heads, so they brake and later go on from where they were
      r.render(out, now, dt * (1 - this.still.amount), this.beat, a.barOffset, d.view ?? d, a, mix);
      this.still.apply(out, r.rig, dt, d.params.brightness, mix);
    }
    this.slow += dt;
    if (this.slow >= 1) {
      if (this.running) {
        this.advisor.tick(this.slow, d, a);
        this.hist.copyWithin(0, 3);
        const o = (HIST - 1) * 3;
        this.hist[o] = Math.max(0.01, d.energy);
        this.hist[o + 1] = r ? 1 - r.lit : 0;
        this.hist[o + 2] = ["silence", "calm", "groove", "build", "drop", "break"].indexOf(d.section);
      }
      this.slow = 0;
      if (d.rep.dirty) {
        d.rep.dirty = false;
        this.onScenes(d.rep.scenes.map((s) => ({ ...s })), Array.from(d.taste.w, (x) => Math.round(x * 1e4) / 1e4));
      }
    }
    if (this.running && !dead && a.confidence > 0.35 && now - this.lastTempo > 0.5) {
      this.lastTempo = now;
      this.onTempo(a.bpm, this.beat - a.barOffset);
    }
  }

  report(): AutoReport {
    const a = this.analyzer, d = this.director, r = this.renderer, e = d.ear, f = a.features;
    const src = this.running ? e : this.ear.values;
    const rel = this.beat - a.barOffset, sb = this.beat - d.sectionBeat;
    const hits: [number, number, number] = [this.hits[0], this.hits[1], this.hits[2]];
    this.hits = [a.hits[0], a.hits[1], a.hits[2]];
    return {
      running: this.running, signal: this.seen && !a.silent, db: a.db, clip: a.clip > 0.5, bands: a.bands.slice(), hits,
      bpm: a.bpm, confidence: a.confidence, beat: ((Math.floor(rel) % 4) + 4) % 4, beatPhase: rel - Math.floor(rel), bar: ((Math.floor(sb / 4) % 8) + 8) % 8,
      section: this.running ? d.section : a.silent ? "silence" : "calm", sections: Array.from(this.ear.sections), dropIn: d.dropIn, dropSure: d.dropSure, dropP: d.dropP, club: a.time > 20 ? this.foresight.club : 0.5, kind: this.running ? this.hearKind() : null,
      memory: { minutes: (this.memory.size * 0.24) / 60, state: !d.params.learn ? "off" : this.memory.at >= 0 && !this.memory.own ? (this.memory.sure ? "known" : "maybe") : "learning" },
      audio: {
        energy: src[2], tension: src[0], drop: src[1], robotic: src[3], rhythmic: src[4], melodic: src[5], vocal: src[6], aggressive: src[7],
        bass: a.groups[0], brightness: f[11], density: Math.min(1, f[13] * 0.4 + f[14] * 0.4 + f[15] * 0.4), repetition: a.repetition, syncopation: a.syncopation,
      },
      show: { energy: d.energy, arc: d.arc, tension: d.section === "build" ? Math.max(0.3, e[0]) : e[0], reserve: d.reserve, fatigue: d.fatigue, novelty: d.novelty, contrast: d.contrast, darkness: d.dark, room: r?.room ?? 0, variety: d.rep.variety() },
      elapsed: d.elapsed, moment: d.moment, sceneId: d.scene?.id ?? "", look: r?.look ?? "", scene: d.scene, recalled: d.recalled, few: (d.view ?? d).few, riff: (d.view ?? d).riff !== null, melt: (d.view ?? d).melt !== null, clapping: (d.view ?? d).clapping, locked: d.view !== null, paused: this.still.held, heat: d.heat, knobs: this.running && this.asked.auto ? (Object.fromEntries(KNOBS.map((k) => [k, d.params[k]])) as Record<Knob, number>) : null, blackout: d.blackout, palette: d.colors,
      suggestions: this.advisor.active, history: this.hist.slice(), lit: r?.lit ?? 0, drops: d.drops,
    };
  }
}
