/**
 * Demo show: a complete festival-style stage built from the builtin Neveal generic profiles.
 * Audience at +Z, stage backline at -Z, Y up. Everything is patched without conflicts.
 */
import type { Cue, CueList, EffectInstance, Executor, Fixture, FixtureValues, Group, Show, StageObject, Vec3 } from "../show/types.ts";
import type { FixtureProfile } from "../core/profile/types.ts";
import { createCueList, uid } from "../show/defaults.ts";
import { A } from "../core/attributes.ts";
import { findTemplate } from "../engine/templates.ts";
import { BUILTIN_PROFILES } from "../core/profile/builtin.ts";
import { parseOfl } from "../core/profile/ofl.ts";
import { allocateAddresses, type Occupancy } from "./patchUtils.ts";
import { bestMode } from "./profiles.ts";
import { makeStageObject } from "./sceneOps.ts";
import { hangPositions, trussSectionSize } from "./stageCatalog.ts";
import { freshShow } from "./fileOps.ts";
import { t } from "../i18n/index.ts";

const DECK_H = 1.2;

export function createDemoShow(): Show {
  const base = freshShow();
  const show: Show = { ...base, name: t("demo.name"), settings: { ...base.settings, haze: 0.35, bpm: 128 } };
  const stage: StageObject[] = [];
  const S = (o: StageObject, extra?: Partial<StageObject>) => {
    const obj = { ...o, ...extra };
    stage.push(obj);
    return obj;
  };

  // ---------------------------------------------------------------- stage
  S(makeStageObject("floor", [0, 0, 0], { w: 60, d: 60 }, [0, 0, 0], t("stage.floor")), { locked: true, color: "#15171c" });
  S(makeStageObject("deck", [0, 0, -4], { w: 12, d: 8, h: DECK_H }, [0, 0, 0], t("demo.mainStage")), { color: "#24272e" });
  S(makeStageObject("stairs", [-4.5, 0, 0.8], { w: 1.4, d: 1.6, h: DECK_H, steps: 6 }, [0, 0, 0], t("stage.stairs")));

  const frontY = 6.5;
  const backY = 7.2;
  const frontZ = -0.6;
  const backZ = -7.4;
  const front = S(makeStageObject("truss", [0, frontY, frontZ], { length: 15, section: "box40" }, [0, 0, 0], t("demo.frontTruss")));
  const back = S(makeStageObject("truss", [0, backY, backZ], { length: 15, section: "box40" }, [0, 0, 0], t("demo.backTruss")));
  const half = trussSectionSize("box40") / 2;
  for (const [x, z, y, n] of [
    [-7.5, frontZ, frontY, "FL"],
    [7.5, frontZ, frontY, "FR"],
    [-7.5, backZ, backY, "BL"],
    [7.5, backZ, backY, "BR"],
  ] as [number, number, number, string][]) {
    S(makeStageObject("truss-tower", [x, 0, z], { height: y + half, section: "box40" }, [0, 0, 0], t("stage.trussTower") + " " + n));
  }
  // side trusses joining the towers (top level)
  S(makeStageObject("truss", [-7.5, frontY, (frontZ + backZ) / 2], { length: Math.abs(frontZ - backZ), section: "box30" }, [0, 90, 0], t("demo.sideTruss") + " L"));
  S(makeStageObject("truss", [7.5, frontY, (frontZ + backZ) / 2], { length: Math.abs(frontZ - backZ), section: "box30" }, [0, 90, 0], t("demo.sideTruss") + " R"));

  const screenC = S(makeStageObject("screen", [0, DECK_H + 0.5, -7.9], { w: 8, h: 4.5, pixelPitch: 3.9, curvature: 0 }, [0, 0, 0], t("demo.screenCenter")));
  const screenL = S(makeStageObject("screen", [-10.2, 1.6, -3.2], { w: 3.2, h: 4.8, pixelPitch: 3.9, curvature: 0 }, [0, 22, 0], t("demo.screenLeft")));
  const screenR = S(makeStageObject("screen", [10.2, 1.6, -3.2], { w: 3.2, h: 4.8, pixelPitch: 3.9, curvature: 0 }, [0, -22, 0], t("demo.screenRight")));
  S(makeStageObject("dj-booth", [0, DECK_H, -3.4], { w: 2.6, d: 0.9, h: 1.05 }, [0, 0, 0], t("stage.djBooth")));
  S(makeStageObject("person", [0, DECK_H, -4.3], { h: 1.78 }, [0, 0, 0], "DJ"));
  S(makeStageObject("crowd", [0, 0, 10], { w: 22, d: 14, density: 1.2 }, [0, 0, 0], t("stage.crowd")));
  S(makeStageObject("speaker", [-9, 0, 0.6], { h: 3.2, w: 1.1, d: 0.9 }, [0, 10, 0], t("stage.speaker") + " L"));
  S(makeStageObject("speaker", [9, 0, 0.6], { h: 3.2, w: 1.1, d: 0.9 }, [0, -10, 0], t("stage.speaker") + " R"));
  S(makeStageObject("box", [0, 0, 3.2], { w: 14, h: 1.1, d: 0.3 }, [0, 0, 0], t("demo.barrier")), { color: "#30343d" });

  // ---------------------------------------------------------------- fixtures
  const profiles: Record<string, unknown> = {};
  const parsed = new Map<string, FixtureProfile>();
  const fixtures: Fixture[] = [];
  const occ: Occupancy = new Map();
  let universe = 1;

  const use = (id: string): FixtureProfile => {
    let p = parsed.get(id);
    if (!p) {
      const raw = BUILTIN_PROFILES[id];
      if (!raw) throw new Error("builtin profile missing: " + id);
      p = parseOfl(id, raw);
      parsed.set(id, p);
      profiles[id] = raw;
    }
    return p;
  };

  /** add fixtures of one profile; virtual = universe 0 */
  const add = (profileId: string, name: string, fid0: number, positions: Vec3[], rot: Vec3 | ((i: number) => Vec3), opts?: { parentId?: string | ((i: number) => string); virtual?: boolean; newUniverse?: boolean; names?: string[] }): Fixture[] => {
    const p = use(profileId);
    const mode = bestMode(p);
    if (opts?.newUniverse && occ.size) universe = Math.max(...occ.keys()) + 1;
    const addrs = opts?.virtual ? positions.map(() => ({ universe: 0, address: 1 })) : allocateAddresses(occ, mode.channelCount, positions.length, universe, 1);
    const out = positions.map((pos, i): Fixture => {
      const parentId = typeof opts?.parentId === "function" ? opts.parentId(i) : opts?.parentId;
      return {
        id: uid(),
        fid: fid0 + i,
        name: opts?.names?.[i] ?? `${name} ${i + 1}`,
        profileId,
        mode: mode.name,
        universe: addrs[i].universe,
        address: addrs[i].address,
        transform: { position: pos, rotation: typeof rot === "function" ? rot(i) : rot },
        ...(parentId ? { parentId } : {}),
      };
    });
    fixtures.push(...out);
    return out;
  };

  const HANG: Vec3 = [180, 0, 0];
  const beams = add("neveal:beam-7r", "Beam", 101, hangPositions(back, 12, 0.6), HANG, { parentId: back.id, newUniverse: true });

  const frontPos = hangPositions(front, 16, 0.5);
  const spotPos = frontPos.filter((_, i) => i % 2 === 0);
  const washPos = frontPos.filter((_, i) => i % 2 === 1);
  const spots = add("neveal:spot", "Spot", 201, spotPos, HANG, { parentId: front.id, newUniverse: true });
  const washes = add("neveal:wash-zoom", "Wash", 301, washPos, HANG, { parentId: front.id });

  const pixPos: Vec3[] = [];
  for (let i = 0; i < 8; i++) pixPos.push([-5.6 + i * 1.6, DECK_H, -0.3]);
  const pixels = add("neveal:pixel-bar-12", "Pixel", 401, pixPos, [-15, 0, 0], { newUniverse: true });

  const blinders = add(
    "neveal:blinder-2",
    "Blinder",
    501,
    [
      [-7.2, 3.0, frontZ + 0.3],
      [-7.2, 4.6, frontZ + 0.3],
      [7.2, 3.0, frontZ + 0.3],
      [7.2, 4.6, frontZ + 0.3],
    ],
    [90, 0, 0],
    { newUniverse: true },
  );
  const strobes = add("neveal:strobe", "Strobe", 601, [[-3.75, backY + half, backZ], [3.75, backY + half, backZ]], [90, 0, 0], { parentId: back.id });
  const lasers = add("neveal:laser-rgb", "Laser", 701, [[-5.6, backY + half, backZ], [5.6, backY + half, backZ]], [80, 0, 0], { parentId: back.id });
  const smoke = add("neveal:smoke", "Smoke", 801, [[-5.4, DECK_H, -1.0], [5.4, DECK_H, -1.0]], [0, 0, 0]);
  const hazer = add("neveal:hazer", "Hazer", 803, [[6.6, 0, -8.8]], [0, 0, 0], { names: ["Hazer"] });
  // screens as virtual fixtures (dimmer / tint / clip / speed / fx) linked by parentId
  const screens = [screenC, screenL, screenR];
  add(
    "neveal:led-screen",
    "Screen",
    901,
    screens.map((s) => s.transform.position),
    (i) => screens[i].transform.rotation,
    { virtual: true, parentId: (i) => screens[i].id, names: screens.map((s) => s.name) },
  );

  // ---------------------------------------------------------------- groups
  const ids = (l: Fixture[]) => l.map((f) => f.id);
  const g = (name: string, list: string[], color: string): Group => ({ id: uid(), name, fixtureIds: list, color });
  const groups: Group[] = [
    g(t("demo.g.beams"), ids(beams), "#7c5cff"),
    g(t("demo.g.beamsOdd"), ids(beams.filter((_, i) => i % 2 === 0)), "#a48bff"),
    g(t("demo.g.beamsEven"), ids(beams.filter((_, i) => i % 2 === 1)), "#5b3fd6"),
    g(t("demo.g.spots"), ids(spots), "#43b0ff"),
    g(t("demo.g.washes"), ids(washes), "#ff5fa2"),
    g(t("demo.g.pixels"), ids(pixels), "#22d3ee"),
    g(t("demo.g.blinders"), ids(blinders), "#f5d742"),
    g(t("demo.g.strobes"), ids(strobes), "#e8ebf1"),
    g(t("demo.g.lasers"), ids(lasers), "#39d98a"),
    g(t("demo.g.fog"), ids([...smoke, ...hazer]), "#8892a6"),
  ];

  // ---------------------------------------------------------------- ready-made looks (executors 1-3)
  const v = (list: Fixture[], attrs: Record<number, number> | ((i: number) => Record<number, number>), into: FixtureValues = {}): FixtureValues => {
    list.forEach((f, i) => {
      into[f.id] = { ...(into[f.id] ?? {}), 0: { ...(into[f.id]?.[0] ?? {}), ...(typeof attrs === "function" ? attrs(i) : attrs) } };
    });
    return into;
  };
  const rgb = (r: number, g: number, b: number) => ({ [A.ColorR]: r, [A.ColorG]: g, [A.ColorB]: b });
  const fx = (tplId: string, list: Fixture[]): EffectInstance[] => {
    const tp = findTemplate(tplId);
    return tp ? [tp.make(ids(list))] : [];
  };
  const cue = (number: number, name: string, values: FixtureValues, effects: EffectInstance[] = [], fade = 2): Cue => ({ id: uid(), number, name, fade, delay: 0, trigger: "manual", followTime: 0, values, effects });
  const fan = (i: number, n: number, span: number) => (n > 1 ? -span / 2 + (span * i) / (n - 1) : 0);

  const c1 = v(beams, (i) => ({ [A.Dimmer]: 1, ...rgb(0.25, 0.75, 1), [A.Tilt]: 28, [A.Pan]: fan(i, beams.length, 50) }));
  v(washes, { [A.Dimmer]: 0.85, ...rgb(0.05, 0.2, 1) }, c1);
  v(pixels, { [A.Dimmer]: 0.7, ...rgb(0.1, 0.3, 1) }, c1);
  v(hazer, { [A.Fog]: 0.5, [A.Fan]: 0.6 }, c1);
  const c2 = v(beams, { [A.Dimmer]: 0 });
  v(spots, (i) => ({ [A.Dimmer]: 1, ...rgb(1, 0.85, 0.65), [A.Gobo]: 2, [A.Tilt]: 30, [A.Pan]: fan(i, spots.length, -40) }), c2);
  v(washes, { [A.Dimmer]: 0.75, ...rgb(1, 0.4, 0.04) }, c2);
  v(pixels, { [A.Dimmer]: 1, ...rgb(1, 0.5, 0.1) }, c2);
  const c3 = v(beams, (i) => ({ [A.Dimmer]: 1, ...rgb(1, 0.05, 0.1), [A.Tilt]: 20, [A.Pan]: fan(i, beams.length, -70) }));
  v(spots, { [A.Dimmer]: 1, ...rgb(1, 0.1, 0.15), [A.Gobo]: 0 }, c3);
  v(washes, { [A.Dimmer]: 1, ...rgb(1, 0, 0.08) }, c3);
  v(pixels, { [A.Dimmer]: 1, ...rgb(1, 1, 1) }, c3);
  v(lasers, { [A.Dimmer]: 1, ...rgb(1, 0, 0) }, c3);

  const looks: CueList = {
    ...createCueList(t("demo.cl.looks")),
    color: "#7c5cff",
    cues: [cue(1, t("demo.cue.blue"), c1, fx("circle", beams)), cue(2, t("demo.cue.amber"), c2, fx("pixelRainbow", pixels)), cue(3, t("demo.cue.red"), c3, [...fx("ballyhoo", beams), ...fx("dimmerChase", pixels)], 1)],
  };
  const fog: CueList = { ...createCueList(t("demo.cl.fog")), color: "#8892a6", offFade: 0, cues: [cue(1, t("demo.cl.fog"), v(smoke, { [A.Fog]: 1, [A.Fan]: 1 }), [], 0)] };
  const blind: CueList = { ...createCueList(t("demo.cl.blinders")), color: "#f5d742", offFade: 0.3, cues: [cue(1, t("demo.cl.blinders"), v(blinders, { [A.Dimmer]: 1, ...rgb(1, 0.8, 0.5) }), [], 0)] };
  const exec = (slot: number, cl: CueList, buttons: Executor["buttons"]): Executor => ({ id: uid(), page: 1, slot, cuelistId: cl.id, faderFn: "master", buttons });

  return {
    ...show,
    stage,
    fixtures,
    profiles,
    groups,
    cuelists: [looks, fog, blind],
    executors: [exec(1, looks, ["go", "back", "off"]), exec(2, fog, ["flash", "toggle"]), exec(3, blind, ["flash", "toggle"])],
    settings: { ...show.settings, camera: undefined },
  };
}
