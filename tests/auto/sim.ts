/** plays a synthetic track through the engine + Autoshow, tick by tick, without a real clock */
import { Engine } from "../../src/engine/Engine.ts";
import { AutoShow } from "../../src/auto/auto.ts";
import { applyShowType, defaultParams, type AutoParams, type ShowType } from "../../src/auto/types.ts";
import { makeTrack, type Track } from "../../src/auto/synth.ts";
import { BUILTIN_PROFILES } from "../../src/core/profile/builtin.ts";
import { parseOfl } from "../../src/core/profile/ofl.ts";
import type { Fixture } from "../../src/show/types.ts";

export function rigFixtures(lasers: [number, number, number][] = []): { fixtures: Fixture[]; profiles: Record<string, unknown> } {
  const fixtures: Fixture[] = [], profiles: Record<string, unknown> = {};
  let uni = 1, addr = 1, fid = 1;
  const add = (id: string, pos: [number, number, number][], rot: [number, number, number]) => {
    const p = parseOfl(id, BUILTIN_PROFILES[id]);
    profiles[id] = BUILTIN_PROFILES[id];
    const mode = p.modes.reduce((a, b) => (b.elementCount > a.elementCount ? b : a));
    for (const position of pos) {
      if (addr + mode.channelCount > 512) { uni++; addr = 1; }
      fixtures.push({ id: "f" + fid, fid: fid++, name: id, profileId: id, mode: mode.name, universe: uni, address: addr, transform: { position, rotation: rot } });
      addr += mode.channelCount;
    }
  };
  const row = (n: number, w: number, y: number, z: number) => Array.from({ length: n }, (_, i): [number, number, number] => [-w / 2 + (w * i) / (n - 1), y, z]);
  add("neveal:beam-7r", row(12, 14, 7, -7), [180, 0, 0]);
  add("neveal:wash-zoom", row(8, 13, 6.4, -0.6), [180, 0, 0]);
  add("neveal:pixel-bar-12", row(8, 11, 1.2, -0.3), [-15, 0, 0]);
  add("neveal:blinder-2", row(4, 14, 4, -0.3), [90, 0, 0]);
  add("neveal:strobe", row(2, 8, 7.4, -7.4), [90, 0, 0]);
  add("neveal:smoke", row(2, 10, 1.2, -1), [0, 0, 0]);
  // aimed 38 degrees up / level at the audience / straight down from the truss
  lasers.forEach((rot, i) => add("neveal:laser-rgb", [[-4 + i * 4, 1.2, -6]], rot));
  return { fixtures, profiles };
}

export interface Sim { auto: AutoShow; engine: Engine; out: Float32Array; tr: Track }
export function start(params: Partial<AutoParams> & { type?: ShowType }, seed: number, tr: Track, lasers: [number, number, number][] = []): Sim {
  const p = { ...applyShowType(defaultParams(), params.type ?? "festival"), ...params };
  const auto = new AutoShow(p, seed), engine = new Engine();
  engine.base = auto;
  auto.onTempo = (b, k) => engine.followClock(b, k);
  const r = rigFixtures(lasers);
  engine.handle({ t: "patch", ...r });
  auto.handle({ t: "auto.venue", venue: { stage: [0, 2.7, -4], crowd: [0, 1.7, 10] } });
  auto.handle({ t: "auto.audio", rate: tr.rate });
  auto.handle({ t: "auto.run", on: true });
  return { auto, engine, out: new Float32Array(0), tr };
}
export function play(sim: Sim, seconds: number, each: (t: number, dt: number) => void, from = 0): void {
  const dt = 1 / 60, block = Math.round(sim.tr.rate / 60), pcm = sim.tr.pcm;
  for (let i = 0; i < seconds * 60; i++) {
    const o = Math.floor(from * sim.tr.rate) + i * block;
    if (o + block <= pcm.length) sim.auto.feed(pcm.subarray(o, o + block), i * dt);
    sim.out = sim.engine.tick(i * dt).logical;
    each(from + i * dt, dt);
  }
}
export { makeTrack };
