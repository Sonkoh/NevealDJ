/**
 * Layout proposals: every template (frontal rig, U, perimeter, ...) is laid out for the actual room
 * and inventory, checked against walls / doors / columns, measured and ranked for the chosen goal.
 *
 * Steps per template: focus area (deck, booth, screens, speakers) -> lighting zones (lines on truss,
 * ceiling, towers, floor, walls) -> split fixtures over the zones by affinity -> place -> measure.
 * Deterministic and pure; metrics are geometric estimates, not photometric calculations.
 */
import type { StageObjectType, Vec3 } from "../show/types.ts";
import { stageObjectSize, trussSectionSize } from "../app/stageCatalog.ts";
import type { FixtureItem, FixtureSpec, MetricId, PlacedFixture, PlacedStage, PlanGoal, PlannerDoc, PlanWarning, Proposal, StageItem, TemplateId } from "./types.ts";
import { aimEuler, clamp, DEG, dirToWorld, type Frame, insideRoom, obstacleRects, overlaps, r3, rayToWall, type Rect, toWorld } from "./geom.ts";

type Role = "head" | "wash" | "bar" | "blinder" | "laser" | "effect" | "fog";
type Zone =
  | "back" | "front" | "sides" | "center" | "floorBack" | "floorFront" | "corners" | "uplight" | "upBack" | "towers" | "towerTop" | "fog"
  | "mid" | "fingers" | "vee" | "pods" | "wall" | "portal" | "portalSide" | "ladders" | "delay" | "runway" | "square";

/**
 * The layouts used in real events. `goals`: the kinds of event each one suits: with a stage the audience stands in front
 * of it, so nothing surrounds the room; a dance floor may be surrounded. `key`: what makes it different; without lights
 * there it is not worth proposing.
 */
const PLANS: Record<TemplateId, { zones: Zone[]; key: Zone[]; goals: PlanGoal[] }> = {
  frontal: { zones: ["back", "front", "floorBack", "floorFront"], key: [], goals: ["party", "concert", "elegant", "speech", "stream"] },
  layers: { zones: ["back", "mid", "front", "floorBack", "floorFront"], key: ["mid"], goals: ["concert", "speech", "stream"] },
  fingers: { zones: ["fingers", "back", "front", "floorBack", "floorFront"], key: ["fingers"], goals: ["concert", "party"] },
  vee: { zones: ["vee", "front", "floorBack", "floorFront"], key: ["vee"], goals: ["concert", "party", "stream"] },
  pods: { zones: ["pods", "front", "floorBack", "floorFront"], key: ["pods"], goals: ["concert", "party", "stream"] },
  wall: { zones: ["wall", "front", "floorFront"], key: ["wall"], goals: ["concert", "party", "stream"] },
  portal: { zones: ["portal", "portalSide", "back", "floorBack", "floorFront"], key: ["portal", "portalSide"], goals: ["concert", "party", "elegant", "speech", "stream"] },
  ladders: { zones: ["ladders", "back", "front", "floorBack"], key: ["ladders"], goals: ["concert", "speech", "stream"] },
  delay: { zones: ["back", "front", "delay", "floorBack", "floorFront"], key: ["delay"], goals: ["concert", "speech", "party"] },
  runway: { zones: ["runway", "back", "front", "floorBack", "floorFront"], key: ["runway"], goals: ["concert", "elegant", "party"] },
  towers: { zones: ["towers", "towerTop", "floorBack", "floorFront"], key: ["towers", "towerTop"], goals: ["party", "concert", "elegant", "speech", "stream"] },
  square: { zones: ["square", "back", "floorBack", "floorFront"], key: ["square"], goals: ["party"] },
  // everything on a single truss: only when it is asked for, and then only these
  oneBack: { zones: ["back"], key: ["back"], goals: ["party", "concert", "elegant", "speech", "stream"] },
  oneMid: { zones: ["mid"], key: ["mid"], goals: ["party", "concert", "elegant", "speech", "stream"] },
  oneFront: { zones: ["front"], key: ["front"], goals: ["party", "concert", "elegant", "speech", "stream"] },
  central: { zones: ["center", "floorBack", "floorFront", "uplight", "corners"], key: ["center"], goals: ["party"] },
  u: { zones: ["back", "sides", "front", "floorBack", "floorFront", "uplight", "corners"], key: ["sides"], goals: ["party", "elegant"] },
  perimeter: { zones: ["sides", "corners", "uplight", "upBack", "floorFront", "floorBack"], key: [], goals: ["party", "elegant"] },
  corner: { zones: ["towers", "towerTop", "front", "floorBack", "floorFront", "uplight"], key: [], goals: ["party", "elegant"] },
  side: { zones: ["back", "front", "floorBack", "floorFront", "uplight", "corners"], key: [], goals: ["party", "elegant"] },
};

const AFFINITY: Record<Exclude<Role, "fog">, Partial<Record<Zone, number>>> = {
  head: { back: 3, center: 3, sides: 2, front: 1, floorBack: 1.5, towerTop: 4, towers: 0.3, corners: 1.5, mid: 2.5, fingers: 4, vee: 4, pods: 4, wall: 3, portal: 3, portalSide: 1.5, ladders: 1.5, delay: 1, runway: 1.5, square: 4 },
  wash: { front: 3, sides: 2, back: 1, center: 1.5, towers: 2.5, uplight: 1, upBack: 0.8, corners: 0.6, floorBack: 0.4, mid: 1.5, fingers: 1, vee: 1.5, pods: 1.5, wall: 0.5, portal: 2, portalSide: 1.5, ladders: 3, delay: 1.5, runway: 0.3, square: 1.5 },
  bar: { floorFront: 3, back: 1, towers: 1, uplight: 0.8, upBack: 1, floorBack: 1, mid: 0.8, fingers: 1, vee: 1.5, pods: 1, wall: 4, portal: 1.5, portalSide: 3, ladders: 1.5, delay: 0.6, runway: 4, square: 1.5 },
  blinder: { back: 2, towers: 2, sides: 0.6, center: 0.5, floorBack: 1, corners: 0.5, front: 1, mid: 1, fingers: 1, vee: 1.5, pods: 1.5, wall: 2, portal: 2.5, portalSide: 2.5, ladders: 0.5, delay: 1.5, runway: 0.5, square: 1 },
  laser: { back: 4, towers: 1.5, floorBack: 0.5, sides: 0.5, corners: 0.1, mid: 2, wall: 2, portal: 4, portalSide: 0.6, towerTop: 4, vee: 2, pods: 1.5, center: 1, square: 1, front: 1, fingers: 0.8, ladders: 0.6, delay: 0.1 },
  effect: { center: 4, back: 2, sides: 1.5, front: 1.5, towers: 2, corners: 0.8, mid: 1.5, fingers: 3, vee: 3, pods: 3, wall: 3, portal: 2.5, portalSide: 2.5, ladders: 1, delay: 3, runway: 1.5, square: 3 },
};

/** goal multipliers on top of the affinities */
const GOAL_AFFINITY: Record<PlanGoal, Partial<Record<Role, Partial<Record<Zone, number>>>>> = {
  party: { head: { center: 1.5, corners: 1.3 }, wash: { sides: 1.5, front: 0.6 } },
  concert: { head: { back: 1.5, floorBack: 1.4 }, wash: { front: 1.2, back: 1.5 } },
  elegant: { wash: { uplight: 6, upBack: 6, front: 0.8 }, bar: { uplight: 4, upBack: 4 }, head: { floorBack: 0.4 } },
  speech: { wash: { front: 3 }, head: { front: 3, floorBack: 0.3, center: 0.5 }, bar: { uplight: 2, upBack: 3 } },
  stream: { wash: { front: 2 }, head: { floorBack: 1.5, back: 1.3 }, bar: { floorBack: 2, upBack: 3 } },
};

const GOAL_WEIGHTS: Record<PlanGoal, Partial<Record<MetricId, number>>> = {
  party: { coverage: 0.3, impact: 0.3, space: 0.3, ease: 0.1 },
  concert: { impact: 0.4, visibility: 0.3, coverage: 0.1, space: 0.1, ease: 0.1 },
  elegant: { ambience: 0.45, space: 0.25, visibility: 0.15, ease: 0.15 },
  speech: { visibility: 0.5, space: 0.2, ease: 0.2, ambience: 0.1 },
  stream: { visibility: 0.4, impact: 0.3, ease: 0.2, ambience: 0.1 },
};
const MAX_RIG: Record<PlanGoal, number> = { party: 5, concert: 6.5, elegant: 4, speech: 5, stream: 4 };
const CROWD_DENSITY: Record<PlanGoal, number> = { party: 1.2, concert: 1.5, elegant: 0.4, speech: 0.9, stream: 0 };
/** how much each zone reads as "show" from the audience */
const ZONE_IMPACT: Record<Zone, number> = { back: 1, center: 0.9, towers: 0.8, towerTop: 0.9, sides: 0.75, floorBack: 0.85, corners: 0.7, floorFront: 0.6, front: 0.3, upBack: 0.35, uplight: 0.25, fog: 0, mid: 0.85, fingers: 1, vee: 1, pods: 0.95, wall: 1, portal: 0.95, portalSide: 0.85, ladders: 0.65, delay: 0.6, runway: 0.85, square: 0.95 };
/** places in the air: lasers go there, and to the floor only when there is none */
const HIGH: Zone[] = ["back", "front", "sides", "center", "mid", "fingers", "vee", "pods", "portal", "square", "towers", "towerTop", "wall", "portalSide", "ladders"];
/** lines that go up: the lasers take the top */
const UPRIGHT: Zone[] = ["towers", "wall", "portalSide", "ladders", "delay"];
const ONE: TemplateId[] = ["oneBack", "oneMid", "oneFront"];
const HUNG: Zone[] = ["back", "front", "sides", "center", "mid", "fingers", "vee", "pods", "portal", "square"];
/** floor zones that are off the stage; around the audience / along the side walls */
const OFF_STAGE: Zone[] = ["floorFront", "corners", "uplight", "upBack"];
const AROUND: Zone[] = ["corners", "uplight"];
/** share of the room for the stage when a bigger one is proposed: width, depth */
const STAGE_SHARE: Record<PlanGoal, [number, number]> = { party: [0.5, 0.18], concert: [0.66, 0.24], elegant: [0.42, 0.16], speech: [0.55, 0.2], stream: [0.5, 0.2] };
/** events where everybody looks at the stage */
const STAGED: PlanGoal[] = ["concert", "speech", "stream"];

export function roleOf(kind: FixtureSpec["kind"]): Role | null {
  switch (kind) {
    case "moving-head": case "scanner": return "head";
    case "wash-bar": case "pixel-bar": return "bar";
    case "blinder": case "strobe": case "matrix": return "blinder";
    case "laser": return "laser";
    case "flower": return "effect";
    case "smoke": case "hazer": case "fan": return "fog";
    case "screen": return null;
    default: return "wash";
  }
}

interface Line {
  a: Vec3;
  b: Vec3;
  /** Proposal.stage indices of the truss segments under this line */
  parents: number[];
  floor: boolean;
  /** the lights stand on the truss instead of hanging from it */
  over?: boolean;
}
interface ZoneBuild {
  lines: Line[];
}
interface Unit {
  item: FixtureItem;
  spec: FixtureSpec;
  role: Role;
}

interface Focus {
  width: number;
  /** front edge of the stage area (local z) */
  front: number;
  /** where floor lights behind the booth go (local z) */
  backZ: number;
  /** performer position (local) and floor height there */
  actor: [number, number];
  deckH: number;
  /** half width including the main speakers */
  outer: number;
  /** half width of the screens behind the stage */
  screens: number;
  collisions: number;
}

/** do two floor segments cross (or touch within the width of a truss)? */
function cross(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): boolean {
  const wide = (p: [number, number], q: [number, number]): [[number, number], [number, number]] => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, x = ((q[0] - p[0]) / l) * 0.2, z = ((q[1] - p[1]) / l) * 0.2;
    return [[p[0] - x, p[1] - z], [q[0] + x, q[1] + z]];
  };
  const side = (p: [number, number], q: [number, number], r: [number, number]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const [p, q] = wide(a, b), [r, t] = wide(c, d);
  return side(p, q, r) * side(p, q, t) < 0 && side(r, t, p) * side(r, t, q) < 0;
}

/** units of a truss section list, consumed while building */
interface Pool {
  truss: { item: StageItem; length: number }[];
  towers: { item: StageItem; height: number }[];
}

class Builder {
  doc: PlannerDoc;
  frame: Frame;
  specs: Map<string, FixtureSpec>;
  stage: PlacedStage[] = [];
  /** solid floor footprints */
  occ: Rect[] = [];
  obstacles: Rect[];
  decks: { r: Rect; h: number }[] = [];
  unplaced: Record<string, number> = {};
  warnings: PlanWarning[] = [];
  extras: Proposal["extras"] = [];
  pool: Pool = { truss: [], towers: [] };
  template: TemplateId;
  /** hanging truss already built: ends and height */
  runs: { a: [number, number]; b: [number, number]; y: number }[] = [];
  /** walkway from the stage into the audience (local) */
  tongue: { w: number; z0: number; z1: number; x: number } | null = null;

  constructor(doc: PlannerDoc, specs: Map<string, FixtureSpec>, frame: Frame, template: TemplateId) {
    this.template = template;
    this.doc = doc;
    this.specs = specs;
    this.frame = frame;
    this.obstacles = obstacleRects(doc.room);
  }

  miss(id: string, n = 1) {
    if (n > 0) this.unplaced[id] = (this.unplaced[id] ?? 0) + n;
  }
  items(...types: StageObjectType[]): StageItem[] {
    return this.doc.items.filter((i): i is StageItem => i.kind === "stage" && types.includes(i.type) && i.qty > 0);
  }
  /** height of the hanging lights: higher in a big room */
  get rigTop(): number {
    // (a single truss also carries lights on top of it: they need their room)
    const { h, w } = this.doc.room, over = ONE.includes(this.template) && h >= 3.7 ? 1 : 0.25;
    return Math.min(h - over, MAX_RIG[this.doc.goal] * clamp(w / 16, 1, 1.5));
  }
  /** free width centred on the frame axis at local depth z (at local x offset 0) */
  widthAt(z: number): number {
    const [x, wz] = toWorld(this.frame, 0, z);
    if (Math.abs(x) > this.doc.room.w / 2 || Math.abs(wz) > this.doc.room.d / 2) return 0;
    const [dx, , dz] = dirToWorld(this.frame, [1, 0, 0]);
    return 2 * Math.min(rayToWall(this.doc.room, x, wz, dx, dz), rayToWall(this.doc.room, x, wz, -dx, -dz));
  }
  get depth(): number {
    const [dx, , dz] = dirToWorld(this.frame, [0, 0, 1]);
    // start a hair inside so a corner origin is not on two walls at once
    const [x, z] = toWorld(this.frame, 0, 0.001);
    return rayToWall(this.doc.room, x, z, dx, dz);
  }
  /** first local depth (from `from`) where `w` metres fit across; null when they never do */
  depthFor(w: number, from: number): number | null {
    const D = this.depth;
    for (let z = from; z <= D; z += 0.05) if (this.widthAt(z) >= w - 1e-6) return z;
    return null;
  }

  rect(lx: number, lz: number, w: number, d: number, yaw = 0): Rect {
    const [x, z] = toWorld(this.frame, lx, lz);
    return { x, z, w, d, yaw: this.frame.yaw + yaw };
  }
  free(r: Rect): boolean {
    return insideRoom(this.doc.room, r) && !this.occ.some((o) => overlaps(o, r)) && !this.obstacles.some((o) => overlaps(o, r));
  }
  /** is there a speaker right in front of this place, towards the audience? */
  hidden(r: Rect): boolean {
    const [fx, , fz] = dirToWorld(this.frame, [0, 0, 1]);
    return this.stage.some((s) => {
      if (s.type !== "speaker") return false;
      const dx = s.position[0] - r.x, dz = s.position[2] - r.z;
      return dx * fx + dz * fz > 0 && Math.abs(dx * fz - dz * fx) < (stageObjectSize("speaker", s.params)[0] + r.w) / 2 + 0.1;
    });
  }
  /** floor height under a footprint; null when it straddles a deck edge */
  surface(r: Rect): number | null {
    let h = 0;
    for (const d of this.decks) {
      if (!overlaps(d.r, r)) continue;
      const c = Math.cos(d.r.yaw * DEG), s = Math.sin(d.r.yaw * DEG);
      const dx = r.x - d.r.x, dz = r.z - d.r.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const c2 = Math.abs(Math.cos((r.yaw - d.r.yaw) * DEG)), s2 = Math.abs(Math.sin((r.yaw - d.r.yaw) * DEG));
      const inside = Math.abs(lx) + (r.w * c2 + r.d * s2) / 2 <= d.r.w / 2 + 0.03 && Math.abs(lz) + (r.w * s2 + r.d * c2) / 2 <= d.r.d / 2 + 0.03;
      if (!inside) return null;
      h = Math.max(h, d.h);
    }
    return h;
  }

  put(item: StageItem | null, type: StageObjectType, params: PlacedStage["params"], r: Rect, y: number, solid = true): number {
    const size = stageObjectSize(type, params);
    // a truss is positioned by its axis, everything else by its base
    if (y + (type === "truss" ? size[1] / 2 : size[1]) > this.doc.room.h + 0.01) this.warnOnce({ key: "tooTall", vars: { type } });
    this.stage.push({ type, params, position: [r3(r.x), r3(y), r3(r.z)], rotation: [0, r3(r.yaw), 0], ...(item ? { itemId: item.id } : { suggested: true }) });
    if (solid) this.occ.push(r);
    return this.stage.length - 1;
  }
  warnOnce(w: PlanWarning) {
    if (!this.warnings.some((o) => o.key === w.key && JSON.stringify(o.vars) === JSON.stringify(w.vars))) this.warnings.push(w);
  }
  extra(type: "truss" | "truss-tower" | "deck", size: number, count = 1) {
    const e = this.extras.find((x) => x.type === type && x.size === size);
    if (e) e.count += count;
    else this.extras.push({ type, size, count });
  }

  // ---------------------------------------------------------------- focus area

  focus(shift: number): Focus {
    const room = this.doc.room;
    const goal = this.doc.goal;
    let collisions = 0;
    const hit = (r: Rect) => {
      if (!insideRoom(room, r) || this.obstacles.some((o) => overlaps(o, r))) collisions++;
    };
    const units = (items: StageItem[]) => items.flatMap((item) => Array.from({ length: item.qty }, () => ({ item, size: stageObjectSize(item.type, item.params) })));

    const speakers = units(this.items("speaker"));
    const mainSpk = speakers.slice(0, 2);
    const spkW = mainSpk.length ? Math.max(...mainSpk.map((s) => s.size[0])) + 0.3 : 0;

    // screens: one row against the wall behind everything
    const screens = units(this.items("screen"));
    let z = 0.12;
    let screenRow: typeof screens = screens.slice();
    let screenW = 0;
    for (; screenRow.length; screenRow = screenRow.slice(0, -1)) {
      screenW = screenRow.reduce((s, u) => s + u.size[0], 0) + (screenRow.length - 1) * 0.4;
      const zs = this.depthFor(screenW + 0.1 + Math.abs(shift) * 2, z);
      if (zs != null && zs < this.depth * 0.5) {
        z = zs;
        break;
      }
      this.miss(screenRow[screenRow.length - 1].item.id);
    }
    const screenZ = z;
    if (screenRow.length) z += 0.12;

    // decks: grouped into the most stage-like block that fits
    const decks = units(this.items("deck"));
    let deckW = 0, deckD = 0, deckH = 0;
    let deckZ = z;
    if (decks.length) {
      const base = decks[0];
      const same = decks.filter((d) => d.size.every((v, i) => v === base.size[i]));
      decks.filter((d) => !same.includes(d)).forEach((d) => this.miss(d.item.id));
      let best = null as { cols: number; rows: number; z: number; err: number } | null;
      for (let n = same.length; n > 0 && !best; n--) {
        for (let rows = 1; rows <= n; rows++) {
          if (n % rows) continue;
          const cols = n / rows;
          const w = cols * base.size[0], d = rows * base.size[2];
          const zs = this.depthFor(w + 2 * Math.abs(shift), z);
          if (zs == null || zs + d > this.depth * 0.6) continue;
          const wide = zs != null && this.widthAt(zs + d) >= w + 2 * spkW ? 0 : 1;
          const err = Math.abs(w / d - 2) + wide;
          if (!best || err < best.err) best = { cols, rows, z: zs, err };
        }
        if (!best) this.miss(same[n - 1].item.id);
      }
      if (best) {
        deckW = best.cols * base.size[0];
        deckD = best.rows * base.size[2];
        deckH = base.size[1];
        deckZ = best.z;
        let k = 0;
        for (let r = 0; r < best.rows; r++) {
          for (let c = 0; c < best.cols; c++) {
            const rc = this.rect(shift + (c - (best.cols - 1) / 2) * base.size[0], deckZ + (r + 0.5) * base.size[2], base.size[0], base.size[2]);
            this.put(same[k].item, "deck", same[k].item.params, rc, 0, false);
            k++;
          }
        }
        const all = this.rect(shift, deckZ + deckD / 2, deckW, deckD);
        this.decks.push({ r: all, h: deckH });
        hit(all);
      }
    }

    // a bigger stage: more platform at both sides and in front of the own one
    if (this.doc.suggestStage !== false && this.frame.yaw !== 45 && Math.min(this.widthAt(z), this.depth) >= 7) {
      const [kw, kd] = STAGE_SHARE[goal];
      if (!deckD) deckZ = z;
      const across = this.widthAt(deckZ) - 2 * Math.abs(shift);
      const W = Math.min(across * kw, across - 2 * spkW - 0.8, 24), D = clamp(this.depth * kd, 2, 12);
      const h = deckH || clamp(Math.round(room.h) / 10, 0.4, 1);
      let side = deckD ? Math.max(0, Math.floor((W - deckW) / 2)) : Math.max(1, Math.floor(W / 2));
      let ahead = Math.max(0, Math.round(D - deckD));
      const whole = (): Rect => this.rect(shift, deckZ + (deckD + ahead) / 2, deckW + 2 * side, deckD + ahead);
      while (side + ahead > 0 && this.obstacles.some((o) => overlaps(o, whole()))) { side = Math.max(0, side - 1); ahead = Math.max(0, ahead - 1); }
      const total = deckW + 2 * side, area = total * (deckD + ahead) - deckW * deckD;
      if (area > 1.9 && total >= 2 && deckD + ahead >= 1) {
        const add = (x: number, zc: number, w: number, d: number) => { if (w > 0.1 && d > 0.1) this.put(null, "deck", { w: r3(w), d: r3(d), h: deckH || h }, this.rect(shift + x, zc, w, d), 0, false); };
        if (deckD) for (const e of [-1, 1]) add((e * (deckW + side)) / 2, deckZ + deckD / 2, side, deckD);
        add(0, deckZ + deckD + ahead / 2, total, ahead);
        this.extra("deck", 2, Math.ceil(area / 2 - 0.01));
        this.decks = [{ r: whole(), h: deckH || h }];
        deckH ||= h;
        deckW = total;
        deckD += ahead;
      }
    }

    // screens hang / stand behind, raised over the performers when there is height for it
    if (screenRow.length) {
      let x = -screenW / 2;
      // widest screen in the middle
      const row = screenRow.slice().sort((a, b) => b.size[0] - a.size[0]);
      const order: typeof row = [];
      row.forEach((u, i) => (i % 2 ? order.push(u) : order.unshift(u)));
      if (order.length === 3) order.splice(0, 3, row[1], row[0], row[2]);
      for (const u of order) {
        const y = clamp(deckH + 1.1, 0.05, Math.max(0.05, room.h - u.size[1] - 0.15));
        const r = this.rect(shift + x + u.size[0] / 2, screenZ, u.size[0], 0.14);
        this.put(u.item, "screen", u.item.params, r, y);
        hit(r);
        x += u.size[0] + 0.4;
      }
    }

    // booths / tables of the performer
    const booths = units(this.items("dj-booth"));
    const people = units(this.items("person"));
    let front = deckD ? deckZ + deckD : z + 0.4;
    let actor: [number, number] = [shift, deckD ? deckZ + deckD * 0.55 : Math.max(z + 1.1, this.depthFor(1.2, z) ?? z)];
    let boothW = 0;
    if (booths.length) {
      boothW = booths.reduce((s, b) => s + b.size[0], 0) + (booths.length - 1) * 0.1;
      const bd = Math.max(...booths.map((b) => b.size[2]));
      const onDeck = deckD >= bd + 0.6 && deckW >= boothW;
      let bz = onDeck ? deckZ + Math.min(Math.max(1 + bd / 2, deckD * 0.45), deckD - bd / 2 - 0.1) : (deckD ? deckZ + deckD + 0.9 : z + 1) + bd / 2;
      const need = this.depthFor(boothW + 2 * Math.abs(shift), bz - bd / 2);
      if (need == null) booths.splice(0).forEach((b) => this.miss(b.item.id));
      else bz = Math.max(bz, need + bd / 2);
      let x = -boothW / 2;
      for (const b of booths) {
        const r = this.rect(shift + x + b.size[0] / 2, bz, b.size[0], b.size[2]);
        this.put(b.item, "dj-booth", b.item.params, r, onDeck ? deckH : 0);
        hit(r);
        x += b.size[0] + 0.1;
      }
      if (booths.length) {
        actor = [shift, bz - bd / 2 - 0.4];
        front = Math.max(front, bz + bd / 2);
      }
    }
    // first person performs (behind the booth), the rest stand beside / in front
    people.forEach((p, i) => {
      const side = i === 0 ? 0 : (i % 2 ? -1 : 1) * Math.ceil(i / 2);
      const pz = i === 0 ? actor[1] : clamp(actor[1] + (booths.length ? 1.9 : 0), 0.3, deckD ? deckZ + deckD - 0.35 : Infinity);
      const x0 = i > 0 && booths.length && pz < front + 0.2 && deckD ? boothW / 2 + 0.5 : 0;
      const px = actor[0] + side * 1.1 + Math.sign(side) * x0;
      const r = this.rect(px, pz, 0.5, 0.4);
      const y = this.surface(r);
      if (y == null || !this.free(r)) this.miss(p.item.id);
      else {
        // the silhouette faces local -Z: turn it towards the audience
        this.put(p.item, "person", p.item.params, { ...r, yaw: r.yaw + 180 }, y);
        if (i > 0) front = Math.max(front, pz + 0.4);
      }
    });
    front = Math.max(front, 1);
    const width = Math.max(deckW, boothW, 1.2);

    // speakers: main pair flanking the stage, the rest stacked outwards or in the far corners
    let outer = width / 2;
    speakers.forEach((s, i) => {
      const [w, , d] = s.size;
      const side = i % 2 ? 1 : -1;
      const pair = Math.floor(i / 2);
      const tries: Rect[] = [];
      const toe = 12;
      const x0 = width / 2 + 0.2 + w / 2;
      const flank = (k: number) => this.rect(shift + side * (x0 + k * (w + 0.15)), Math.max(front - d / 2, d / 2 + 0.1), w, d, -side * toe);
      const far = (): Rect => {
        const hx = room.w / 2 - w / 2 - 0.35, hz = room.d / 2 - d / 2 - 0.35;
        const [ex, ez] = toWorld(this.frame, side * 100, 100);
        const x = clamp(ex, -hx, hx), zz = clamp(ez, -hz, hz);
        return { x, z: zz, w, d, yaw: Math.atan2(-x, -zz) / DEG };
      };
      if (pair > 0 && goal === "party") tries.push(far());
      for (let k = pair; k < pair + 4; k++) tries.push(flank(k));
      for (let dz = 0.3; dz <= 1.8; dz += 0.3) {
        const f = flank(0);
        const [ox, , oz] = dirToWorld(this.frame, [0, 0, dz]);
        tries.push({ ...f, x: f.x + ox, z: f.z + oz });
      }
      if (pair > 0) tries.push(far());
      const r = tries.find((q) => this.free(q) && this.surface(q) === 0);
      if (!r) return this.miss(s.item.id);
      this.put(s.item, "speaker", s.item.params, r, 0);
      if (pair === 0) outer = Math.max(outer, x0 + w / 2);
    });

    if (this.template === "runway" && this.doc.suggestStage !== false && deckD) {
      const w = deckW >= 10 ? 3 : 2, len = Math.floor(clamp((this.depth - front) * 0.35, 0, 10));
      const r = this.rect(shift, deckZ + deckD + len / 2, w, len);
      if (len >= 2 && this.free(r)) {
        this.put(null, "deck", { w, d: len, h: deckH }, r, 0, false);
        this.extra("deck", 2, Math.ceil((w * len) / 2));
        this.decks.push({ r, h: deckH });
        this.tongue = { w, z0: deckZ + deckD, z1: deckZ + deckD + len, x: shift };
      }
    }

    return { width, front, screens: screenRow.length ? screenW / 2 : 0, backZ: (deckD ? deckZ : z) + 0.32, actor, deckH: this.surfaceAt(actor), outer, collisions };
  }
  surfaceAt(p: [number, number]): number {
    return this.surface(this.rect(p[0], p[1], 0.05, 0.05)) ?? 0;
  }

  // ---------------------------------------------------------------- rig

  resetPool() {
    const u = (type: StageObjectType) => this.items(type).flatMap((item) => Array.from({ length: item.qty }, () => item));
    this.pool = {
      truss: u("truss").map((item) => ({ item, length: stageObjectSize("truss", item.params)[0] })).sort((a, b) => b.length - a.length),
      towers: u("truss-tower").map((item) => ({ item, height: stageObjectSize("truss-tower", item.params)[1] })).sort((a, b) => b.height - a.height),
    };
  }
  take(pool: Pool, max: number): Pool["truss"] {
    const out: Pool["truss"] = [];
    let sum = 0;
    for (let i = 0; i < pool.truss.length; ) {
      if (sum + pool.truss[i].length <= max + 0.01) {
        sum += pool.truss[i].length;
        out.push(pool.truss.splice(i, 1)[0]);
      } else i++;
    }
    return out;
  }

  /**
   * One or two (mirrored) hanging lines. Own truss first, then the ceiling, then suggested truss on
   * towers. Nothing is committed unless every line of the zone can be built.
   */
  rig(lines: { x: number; z: number; yaw: number; max: number; drop?: number }[], minLen: number, opts: { /** stands on towers even if the ceiling can hold it */ stand?: boolean; /** the shape is the point: truss, not loose lights on the ceiling */ shape?: boolean } = {}): ZoneBuild | null {
    const { suggestRig } = this.doc, single = ONE.includes(this.template);
    const room = opts.stand ? { ...this.doc.room, canHang: false } : this.doc.room;
    const half0 = trussSectionSize("box30") / 2;
    const backup: Pool = { truss: this.pool.truss.slice(), towers: this.pool.towers.slice() };
    const plan: { segs: { item: StageItem | null; length: number; section: unknown }[]; ceiling: boolean; towers: (StageItem | null)[]; y: number }[] = [];
    for (const l of lines) {
      if (l.max < 0.8) return (this.pool = backup), null;
      let segs: { item: StageItem | null; length: number; section: unknown }[] = this.take(this.pool, l.max).map((s) => ({ item: s.item, length: s.length, section: s.item.params.section }));
      let own = segs.reduce((s, x) => s + x.length, 0);
      if (own && own < Math.min(minLen, l.max) * 0.5 && ((room.canHang && !single) || suggestRig)) {
        // too short to be useful here: leave it for another zone
        this.pool.truss.push(...segs.map((s) => ({ item: s.item!, length: s.length })));
        this.pool.truss.sort((a, b) => b.length - a.length);
        segs = [];
        own = 0;
      }
      let y = this.rigTop;
      if (!own && room.canHang && !single && !(opts.shape && suggestRig)) {
        plan.push({ segs: [], ceiling: true, towers: [], y: room.h });
        continue;
      }
      if (!own) {
        if (!suggestRig) return (this.pool = backup), null;
        segs = [{ item: null, length: Math.floor(l.max * 2) / 2, section: "box30" }];
        if (segs[0].length < 1) return (this.pool = backup), null;
      }
      const towers: (StageItem | null)[] = [];
      if (!room.canHang) {
        for (let i = 0; i < 2; i++) {
          // own towers only when they fit under the ceiling and are tall enough to walk under
          const k = this.pool.towers.findIndex((t) => t.height <= room.h && t.height >= Math.min(suggestRig ? 2.8 : 2.2, room.h - 0.4));
          if (k >= 0) {
            const tw = this.pool.towers.splice(k, 1)[0];
            towers.push(tw.item);
            y = Math.min(y, tw.height - half0);
          } else if (suggestRig) towers.push(null);
          else return (this.pool = backup), null;
        }
      }
      plan.push({ segs, ceiling: false, towers, y });
    }
    // mirrored lines at the same height
    let y = Math.min(...plan.map((p) => p.y));
    // two truss lines that cross need one to pass under the other
    const ends = plan.map((p, i) => {
      const l = lines[i], c = Math.cos(l.yaw * DEG), s = Math.sin(l.yaw * DEG), h = (p.ceiling ? 0 : p.segs.reduce((q, x) => q + x.length, 0)) / 2;
      return { a: toWorld(this.frame, l.x - h * c, l.z + h * s), b: toWorld(this.frame, l.x + h * c, l.z - h * s) };
    });
    for (let k = 0; k < 2 && y > 3 && ends.some((e) => this.runs.some((r) => Math.abs(r.y - y) < 0.4 && cross(e.a, e.b, r.a, r.b))); k++) y -= 0.45;
    // tower footprints must be free
    const towerRects: Rect[][] = plan.map((p, i) => {
      if (!p.towers.length) return [];
      const L = p.segs.reduce((s, x) => s + x.length, 0);
      const l = lines[i];
      const c = Math.cos(l.yaw * DEG), s = Math.sin(l.yaw * DEG);
      return [-1, 1].map((e) => this.rect(l.x + (e * L * c) / 2, l.z - (e * L * s) / 2, 0.4, 0.4, l.yaw));
    });
    for (const r of towerRects.flat()) if (!this.free(r) || this.surface(r) == null) return (this.pool = backup), null;

    const out: Line[] = plan.map((p, i) => {
      const l = lines[i];
      const c = Math.cos(l.yaw * DEG), s = Math.sin(l.yaw * DEG);
      const L = p.ceiling ? l.max : p.segs.reduce((q, x) => q + x.length, 0);
      const parents: number[] = [];
      const yy = p.ceiling ? p.y : y - (room.canHang ? l.drop ?? 0 : 0);
      if (!p.ceiling) this.runs.push({ ...ends[i], y: yy });
      let at = -L / 2;
      for (const sg of p.segs) {
        const m = at + sg.length / 2;
        at += sg.length;
        parents.push(this.put(sg.item, "truss", sg.item?.params ?? { length: sg.length, section: "box30" }, this.rect(l.x + m * c, l.z - m * s, sg.length, 0.3, l.yaw), yy, false));
        if (!sg.item) this.extra("truss", sg.length);
      }
      p.towers.forEach((tw, k) => {
        const r = towerRects[i][k];
        const base = this.surface(r) ?? 0;
        const h = r3(yy + half0 - base);
        this.put(tw, "truss-tower", tw?.params ?? { height: h, section: "box30" }, r, base);
        if (!tw) this.extra("truss-tower", Math.ceil(h * 2) / 2);
      });
      const drop = p.ceiling ? 0 : trussSectionSize(p.segs[0].section) / 2;
      const [ax, az] = toWorld(this.frame, l.x - (L * c) / 2, l.z + (L * s) / 2);
      const [bx, bz] = toWorld(this.frame, l.x + (L * c) / 2, l.z - (L * s) / 2);
      return { a: [ax, yy - drop, az], b: [bx, yy - drop, bz], parents, floor: false };
    });
    return { lines: out };
  }

  /** vertical towers standing on their own, lights on the face that looks along `face`; left ones first, then their mirrors */
  booms(spots: [number, number][], h: number, face: (x: number) => Vec3): ZoneBuild | null {
    const { room, suggestRig } = this.doc, all = [...spots.map(([x, z]) => [-x, z]), ...spots], rects: Rect[] = [];
    if (h < 1.5 || !spots.length) return null;
    for (const [x, z] of all) {
      const r = [0, 0.25, -0.25, 0.5].map((q) => this.rect(x + Math.sign(x) * q, z, 0.42, 0.42)).find((q) => this.free(q) && this.surface(q) != null && !rects.some((o) => overlaps(o, q)));
      if (!r) return null;
      rects.push(r);
    }
    const own = this.pool.towers.filter((t) => t.height <= room.h && t.height >= 1.5).slice(0, all.length), use = own.length === all.length;
    if (!use && !suggestRig) return null;
    return { lines: rects.map((r, i): Line => {
      const tw = use ? own[i] : null, base = this.surface(r) ?? 0, top = tw ? Math.min(tw.height, room.h - base) : r3(h);
      if (tw) this.pool.towers.splice(this.pool.towers.indexOf(tw), 1);
      else this.extra("truss-tower", Math.ceil(top * 2) / 2);
      this.put(tw?.item ?? null, "truss-tower", tw?.item.params ?? { height: top, section: "box30" }, r, base);
      const [nx, , nz] = dirToWorld(this.frame, face(all[i][0]));
      return { a: [r.x + nx * 0.17, base + Math.min(0.5, top * 0.2), r.z + nz * 0.17], b: [r.x + nx * 0.17, base + top - 0.15, r.z + nz * 0.17], parents: [], floor: false };
    }) };
  }

  floorLine(ax: number, az: number, bx: number, bz: number): Line {
    const [wax, waz] = toWorld(this.frame, ax, az);
    const [wbx, wbz] = toWorld(this.frame, bx, bz);
    return { a: [wax, 0, waz], b: [wbx, 0, wbz], parents: [], floor: true };
  }

  zone(id: Zone, f: Focus, needLen: number, towerLines: Map<Zone, ZoneBuild>): ZoneBuild | null {
    const D = this.depth;
    const { room } = this.doc;
    const sx = f.actor[0];
    const lineMax = (z: number) => Math.max(0, this.widthAt(z) - 0.7);
    const clampX = (z: number, half: number) => Math.min(half, this.widthAt(z) / 2 - 0.3);
    switch (id) {
      case "back": {
        const z = clamp(f.backZ + 0.25, 0.5, D);
        // clear of the stage sides whenever the room allows it
        const L = Math.min(lineMax(z), Math.max(needLen + 0.5, f.width + 0.8, 3));
        return this.rig([{ x: 0, z, yaw: 0, max: L }], needLen, { shape: ONE.includes(this.template) });
      }
      case "front": {
        const y = this.rigTop;
        const rise = Math.max(0.5, y - (f.deckH + 1.6));
        const z = Math.min(Math.max(f.front + 0.9, f.actor[1] + rise * 1.1), f.front + (D - f.front) * 0.6);
        return this.rig([{ x: 0, z, yaw: 0, max: Math.min(lineMax(z), Math.max(needLen + 0.5, 2 * f.outer + 0.9, 3)) }], needLen, { shape: ONE.includes(this.template) });
      }
      case "sides": {
        const z0 = f.front + 0.4, z1 = D - 0.6;
        const L = z1 - z0;
        if (L < 1) return null;
        const zc = (z0 + z1) / 2;
        const x = this.widthAt(zc) / 2 - 0.4;
        // yaw 90 / -90 so that both lines run from the stage towards the audience, mirrored
        return this.rig([{ x: -x, z: zc, yaw: -90, max: Math.min(L, Math.max(needLen + 0.5, L * 0.8)) }, { x, z: zc, yaw: -90, max: Math.min(L, Math.max(needLen + 0.5, L * 0.8)) }], needLen);
      }
      case "center": {
        const z0 = f.front + 0.8, z1 = D - 0.8;
        const zc = (z0 + z1) / 2;
        const gap = Math.min(z1 - z0, 4);
        if (gap < 1.2) return null;
        const L = Math.min(lineMax(zc) - 0.6, Math.max(needLen + 0.5, 3), 8);
        return this.rig([{ x: 0, z: zc - gap / 2, yaw: 0, max: L }, { x: 0, z: zc + gap / 2, yaw: 180, max: L }], needLen);
      }
      case "floorBack": {
        const h = Math.max(f.width / 2, clampX(f.backZ, needLen / 2 + 0.2));
        let half = Math.min(h, this.widthAt(f.backZ) / 2 - 0.1);
        if (this.doc.floorLights === "no") half = Math.min(half, this.decks.length ? f.width / 2 : f.outer);
        return half < 0.3 ? null : { lines: [this.floorLine(sx - half, f.backZ, sx + half, f.backZ)] };
      }
      case "floorFront": {
        const z = f.front + 0.2;
        const half = clampX(z, Math.max(f.width / 2, needLen / 2));
        return half < 0.3 ? null : { lines: [this.floorLine(sx - half, z, sx + half, z)] };
      }
      case "corners": {
        // floor positions around the audience, starting at the far corners
        const z0 = f.front + 0.8, z1 = D - 0.45;
        if (z1 - z0 < 0.5) return null;
        const x = this.widthAt((z0 + z1) / 2) / 2 - 0.4;
        return { lines: [this.floorLine(-x, z1, -x, z0), this.floorLine(x, z1, x, z0)] };
      }
      case "uplight": {
        const a = room.w / 2 - 0.3, b = room.d / 2 - 0.3;
        const W = (ax: number, az: number, bx: number, bz: number): Line => ({ a: [ax, 0, az], b: [bx, 0, bz], parents: [], floor: true });
        if (this.frame.yaw === 90) return { lines: [W(-a, b, a, b), W(-a, -b, a, -b)] };
        if (this.frame.yaw === 45) return { lines: [W(-a, -b, -a, b), W(-a, -b, a, -b)] };
        return { lines: [W(-a, -b, -a, b), W(a, -b, a, b)] };
      }
      case "upBack": {
        const half = this.widthAt(0.3) / 2 - 0.3;
        return half < 0.4 ? null : { lines: [this.floorLine(-half, 0.3, half, 0.3)] };
      }
      case "towers":
      case "towerTop": {
        const cached = towerLines.get(id);
        if (cached) return cached;
        const h0 = Math.min(3, room.h - 0.9);
        if (h0 < 1) return null;
        const own = this.pool.towers.filter((t) => t.height <= room.h).slice(-2);
        if (own.length < 2 && !this.doc.suggestRig) return null;
        const useOwn = own.length === 2;
        let rects: Rect[] | null = null;
        for (const z of [f.front - 0.25, f.front + 0.15, f.front + 0.5, f.front - 0.7]) {
          for (let k = 0; k < 8 && !rects; k++) {
            const x = f.outer + 0.35 + k * 0.15;
            const rs = [-1, 1].map((e) => this.rect(sx + e * x, z, 0.5, 0.5));
            if (rs.every((r) => this.free(r) && this.surface(r) === 0)) rects = rs;
          }
          if (rects) break;
        }
        if (!rects) return null;
        const face: Line[] = [], top: Line[] = [];
        rects.forEach((r, i) => {
          const tw = useOwn ? own[i] : null;
          if (tw) this.pool.towers.splice(this.pool.towers.indexOf(tw), 1);
          const h = tw ? tw.height : r3(h0);
          this.put(tw?.item ?? null, "truss-tower", tw?.item.params ?? { height: h, section: "box30" }, r, 0);
          if (!tw) this.extra("truss-tower", h);
          const [nx, , nz] = dirToWorld(this.frame, [0, 0, 1]);
          const px = r.x + nx * 0.16, pz = r.z + nz * 0.16;
          face.push({ a: [px, Math.min(0.7, h * 0.3), pz], b: [px, h - 0.25, pz], parents: [], floor: false });
          top.push({ a: [r.x, h, r.z], b: [r.x, h, r.z], parents: [], floor: false });
        });
        towerLines.set("towers", { lines: face });
        towerLines.set("towerTop", { lines: top });
        return towerLines.get(id)!;
      }
      case "mid": {
        const z = (f.backZ + 0.25 + f.front) / 2 + 0.3;
        if (f.front - f.backZ < (this.template === "oneMid" ? 1.2 : 2.2)) return null;
        return this.rig([{ x: 0, z, yaw: 0, max: Math.min(lineMax(z), Math.max(needLen + 0.5, f.width + 0.8, 3)) }], needLen, { shape: true });
      }
      case "fingers": {
        // from the front edge of the stage out over the audience
        const z0 = f.front - Math.min(1.2, (f.front - f.backZ) * 0.4), four = room.canHang && this.widthAt(f.front) >= 12;
        const L = Math.min(D - 1 - z0, Math.max(needLen / (four ? 2 : 1) + 0.5, clamp(D * 0.4, 3, 14)));
        const half = Math.min(this.widthAt(z0 + L / 2) / 2 - 0.9, Math.max(f.width / 2, 3));
        if (L < 2 || half < 1.5) return null;
        const xs = four ? [half, half / 3] : [half * 0.62];
        return this.rig([-1, 1].flatMap((e) => xs.map((x) => ({ x: e * x, z: z0 + L / 2, yaw: -90, max: L }))), needLen / xs.length, { shape: true });
      }
      case "vee": {
        // closed over the booth, open towards the audience
        const z0 = f.backZ + 0.3, z1 = Math.min(D - 1, f.front + Math.min(5, (D - f.front) * 0.35));
        const X = Math.min(this.widthAt(z1) / 2 - 0.7, Math.max(f.width / 2 + 1, 3)), x0 = 0.6;
        if (X < 2.2 || z1 - z0 < 1.5) return null;
        const yaw = Math.atan2(z1 - z0, X - x0) / DEG, len = Math.hypot(z1 - z0, X - x0);
        return this.rig([{ x: -(X + x0) / 2, z: (z0 + z1) / 2, yaw, max: len }, { x: (X + x0) / 2, z: (z0 + z1) / 2, yaw: 180 - yaw, max: len }], needLen, { shape: true });
      }
      case "pods": {
        // short pieces at different depths and heights
        const half = Math.min(this.widthAt(f.front) / 2 - 1.3, Math.max(f.width / 2, 3)), n = half >= 6 ? 3 : 2;
        if (!room.canHang || half < 2.6) return null;
        const max = Math.min((half / n) * 1.7, Math.max(2, needLen / n + 0.4), 4), deep = Math.max(1.4, Math.min(5, f.front - f.backZ));
        const l = Array.from({ length: n }, (_, i) => ({ x: half - ((half * 2) / (2 * n - 1)) * i, z: f.backZ + 0.4 + deep * (i % 2 ? 0.15 : 0.95), yaw: 0, max, drop: i % 2 ? 0 : Math.max(0, Math.min(1, this.rigTop - 4)) }));
        return this.rig([...l.map((q) => ({ ...q, x: -q.x })), ...l.map((q) => ({ ...q, yaw: 180 }))], needLen / n, { shape: true });
      }
      case "square": {
        const z = (f.front + D) / 2, s = Math.min(this.widthAt(z) / 2 - 1, (D - f.front) / 2 - 0.8, 4.5);
        if (!room.canHang || s < 1.8) return null;
        const half = (e: number) => [{ x: e * s, z, yaw: -90, max: 2 * s - 0.6 }, { x: (e * s) / 2, z: z - s, yaw: e < 0 ? 0 : 180, max: s - 0.3 }, { x: (e * s) / 2, z: z + s, yaw: e < 0 ? 0 : 180, max: s - 0.3 }];
        return this.rig([...half(-1), ...half(1)], needLen / 4, { shape: true });
      }
      case "wall": {
        // a row of towers behind the performer, clear of the screens
        const inner = f.screens ? f.screens + 0.35 : 0.8, edge = this.widthAt(f.backZ) / 2 - 0.35;
        const half = Math.min(edge, Math.max(f.width / 2 - 0.3, inner + 1.2, 2));
        if (half < inner) return null;
        const n = clamp(Math.floor((half - inner) / 1.1) + 1, 1, 5);
        return this.booms(Array.from({ length: n }, (_, i): [number, number] => [half - (n > 1 ? ((half - inner) / (n - 1)) * i : 0), f.backZ]), Math.min(this.rigTop - f.deckH, 6), () => [0, 0, 1]);
      }
      case "ladders": {
        const x = Math.max(f.outer, f.width / 2) + 0.35, deep = f.front - f.backZ, n = deep >= 5 ? 3 : 2;
        if (x > this.widthAt(f.backZ) / 2 - 0.25 || deep < 1) return null;
        return this.booms(Array.from({ length: n }, (_, i): [number, number] => [x, f.backZ + 0.1 + (deep - 0.5) * (i / (n - 1))]), Math.min(this.rigTop, 4.5), (q) => [-Math.sign(q), 0, 0]);
      }
      case "delay": {
        const deep = D - f.front, x = this.widthAt((f.front + D) / 2) / 2 - 0.6;
        if (deep < 7 || x < 3) return null;
        return this.booms((deep >= 13 ? [0.33, 0.7] : [0.5]).map((k): [number, number] => [x, f.front + deep * k]), Math.min(this.rigTop, 5), (q) => [-Math.sign(q), 0, 0]);
      }
      case "runway": {
        const g = this.tongue;
        if (!g) return null;
        const x = g.w / 2 - 0.27;
        return { lines: [-1, 1].map((e) => this.floorLine(g.x + e * x, g.z0 + 0.1, g.x + e * x, g.z1 - 0.05)) };
      }
      case "portal":
      case "portalSide": {
        const cached = towerLines.get(id);
        if (cached) return cached;
        const z = f.front + 0.3, L = Math.min(lineMax(z), Math.max(2 * f.outer + 0.9, 4, id === "portal" ? needLen + 0.5 : 0));
        const top = this.rig([{ x: 0, z, yaw: 0, max: L }], L * 0.8, { stand: true });
        if (!top) return null;
        const { a, b } = top.lines[0], [nx, , nz] = dirToWorld(this.frame, [0, 0, 1]);
        towerLines.set("portal", top);
        towerLines.set("portalSide", { lines: [a, b].map((q): Line => ({ a: [q[0] + nx * 0.17, 0.5, q[2] + nz * 0.17], b: [q[0] + nx * 0.17, q[1] - 0.45, q[2] + nz * 0.17], parents: [], floor: false })) });
        return towerLines.get(id)!;
      }
      case "fog": {
        const x = Math.min(f.outer + 0.45, this.widthAt(f.front) / 2 - 0.4);
        const z0 = 0.5, z1 = Math.max(f.front + 1, 1.8);
        return { lines: [this.floorLine(sx - x, z0, sx - x, z1), this.floorLine(sx + x, z0, sx + x, z1)] };
      }
    }
  }
}

// -------------------------------------------------------------------- fixtures

const PAIRED: Zone[] = ["sides", "center", "corners", "uplight", "towers", "towerTop", "fog", "fingers", "vee", "pods", "square", "wall", "ladders", "delay", "runway", "portalSide"];

function unitWidth(u: Unit): number {
  const [w, , d] = u.spec.dims;
  return u.role === "head" ? Math.max(w, d) + 0.3 : u.role === "bar" ? w + 0.05 : w + 0.12;
}

/** split every item over the zones by affinity, filling mirrored zones two at a time */
function assign(units: Unit[][], zones: Zone[], caps: Map<Zone, number>, goal: PlanGoal, floor: boolean): { by: Map<Zone, Unit[][]>; left: Unit[] } {
  const by = new Map<Zone, Unit[][]>();
  const used = new Map<Zone, [number, number]>();
  const left: Unit[] = [];
  const lineCap = (z: Zone) => caps.get(z) ?? 0;
  const push = (z: Zone, side: 0 | 1, u: Unit) => {
    const l = by.get(z) ?? [[], []];
    l[side].push(u);
    by.set(z, l);
    const us = used.get(z) ?? [0, 0];
    us[side] += unitWidth(u);
    used.set(z, us);
  };
  // floor lights wanted: about a third of every model goes around the audience (all of the last one in tiny rigs)
  const free = units.filter((l) => l.length && l[0].role !== "fog" && l[0].role !== "laser");
  const share = (l: Unit[]): number => {
    if (!floor || !free.includes(l)) return 0;
    if (l.length >= 4) return Math.max(2, 2 * Math.round(l.length / 6));
    return l === free[free.length - 1] && !free.some((o) => o.length >= 4) ? Math.min(2, l.length) : 0;
  };
  for (const list of units) {
    if (!list.length) continue;
    const { role } = list[0];
    let owed = share(list);
    const w = unitWidth(list[0]);
    const cands: Zone[] = role === "fog" ? ["fog"] : zones;
    const weight = (z: Zone) => (role === "fog" ? 1 : (AFFINITY[role][z] ?? 0.02) * (GOAL_AFFINITY[goal][role]?.[z] ?? 1));
    const mine = new Map<Zone, number>();
    let n = list.length;
    while (n > 0) {
      let best: Zone | null = null, bestScore = -1, bestHigh = false;
      const must = owed > 0 && n <= owed;
      for (const z of cands) {
        if (must && !AROUND.includes(z)) continue;
        if (z === "towerTop" && role !== "head" && role !== "laser") continue;
        const pair = PAIRED.includes(z);
        const us = used.get(z) ?? [0, 0];
        if (z === "towerTop" && us[0] > 0) continue; // one light on each
        if (pair ? us[1] + w > lineCap(z) + 1e-6 || us[0] + w > lineCap(z) + 1e-6 : us[0] + w > lineCap(z) + 1e-6) continue;
        let s = weight(z) / ((mine.get(z) ?? 0) + (pair ? 1.5 : 1));
        if (pair && n === 1) s *= 0.15; // a lone unit breaks the symmetry
        const high = role === "laser" && HIGH.includes(z);
        if (high === bestHigh ? s > bestScore : high) {
          bestScore = s;
          bestHigh = high;
          best = z;
        }
      }
      if (!best && must) {
        owed = 0; // no room for them there
        continue;
      }
      if (!best) {
        left.push(...list.slice(list.length - n));
        break;
      }
      const u = list[list.length - n], n0 = n;
      push(best, 0, u);
      n--;
      if (PAIRED.includes(best) && n > 0) {
        push(best, 1, u);
        n--;
        mine.set(best, (mine.get(best) ?? 0) + 2);
      } else if (!PAIRED.includes(best) && n > 0 && (used.get(best)?.[0] ?? 0) + w <= lineCap(best) + 1e-6) {
        // two at a time as well, so that every line can be mirrored around its centre
        push(best, 0, u);
        n--;
        mine.set(best, (mine.get(best) ?? 0) + 2);
      } else mine.set(best, (mine.get(best) ?? 0) + 1);
      if (AROUND.includes(best)) owed -= n0 - n;
    }
  }
  return { by, left };
}

/** interleave models evenly; mirrored (palindromic) whenever the counts allow it */
function interleave(units: Unit[]): Unit[] {
  const groups = new Map<string, Unit[]>();
  for (const u of units) groups.set(u.item.id, [...(groups.get(u.item.id) ?? []), u]);
  const all: { p: number; g: number; u: Unit }[] = [];
  [...groups.values()].forEach((l, g) => l.forEach((u, k) => all.push({ p: (k + 0.5) / l.length, g, u })));
  return all.sort((a, b) => (Math.abs(a.p - b.p) > 1e-9 ? a.p - b.p : a.p <= 0.5 ? a.g - b.g : b.g - a.g)).map((x) => x.u);
}

/** lines of one side of a mirrored zone */
const sideOf = (lines: Line[]): Line[] => (lines.length > 2 ? lines.slice(0, lines.length / 2) : lines.slice(0, 1));
const lineLen = (l: Line): number => Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1], l.b[2] - l.a[2]);

/** share the lights of each side over its lines; what does not fit comes back */
function spread(lists: Unit[][], lines: Line[]): { per: Unit[][]; rest: Unit[] } {
  if (lines.length <= 2) return { per: lines.map((_, i) => lists[i] ?? []), rest: [] };
  const n = lines.length / 2, per = lines.map((): Unit[] => []), used = lines.map(() => 0), rest: Unit[] = [];
  [0, 1].forEach((s) => (lists[s] ?? []).forEach((u) => {
    const w = unitWidth(u);
    let best = -1;
    for (let i = s * n; i < (s + 1) * n; i++) if (used[i] + w <= lineLen(lines[i]) + 0.02 && (best < 0 || used[i] / lineLen(lines[i]) < used[best] / lineLen(lines[best]) - 1e-9)) best = i;
    if (best < 0) { rest.push(u); return; }
    per[best].push(u);
    used[best] += w;
  }));
  return { per, rest };
}

/** `crowd`: this light is one of those that face the audience */
function beamDir(b: Builder, zone: Zone, role: Role, u: Unit, p: Vec3, f: Focus, crowd: boolean, over = false): Vec3 {
  const { room, goal } = b.doc;
  const fw = (d: Vec3) => dirToWorld(b.frame, d);
  const to = (lx: number, y: number, lz: number): Vec3 => {
    const [x, z] = toWorld(b.frame, lx, lz);
    return [x - p[0], y - p[1], z - p[2]];
  };
  const local = (): [number, number] => {
    const c = Math.cos(b.frame.yaw * DEG), s = Math.sin(b.frame.yaw * DEG);
    const dx = p[0] - b.frame.x, dz = p[2] - b.frame.z;
    return [dx * c - dz * s, dx * s + dz * c];
  };
  const [lx, lz] = local();
  const mid = (f.front + b.depth) / 2;
  if (role === "fog") return [0, 1, 0];
  // lasers stay above the audience: level from the rig, clearly upwards from the floor
  // (from the rig, just enough to open its figures without coming down on anybody: a low ceiling is soon in the way)
  if (role === "laser") {
    if (p[1] <= 2.4) return fw([0, 0.75, 1]);
    const reach = Math.max(2, mid - lz), low = Math.atan2(3 - p[1], p[1] < 3 ? Math.max(1.5, reach * 0.5) : Math.max(4, reach * 2)) / DEG;
    return fw([0, Math.tan(clamp(low + 12, 3, 24) * DEG), 1]);
  }
  if (u.spec.movable) return over ? [0, 1, 0] : HUNG.includes(zone) ? [0, -1, 0] : zone === "towers" ? fw([0, 0, 1]) : [0, 1, 0];
  // a show also lights the people: only what lights faces looks back at the stage
  const show = goal === "party" || goal === "concert", far = f.front + clamp((b.depth - f.front) * 0.45, 2, 10), out = to(lx * 1.15, 1.6, far);
  switch (zone) {
    case "mid": return role === "wash" && !crowd ? to(lx * 0.8, f.deckH, f.front) : out;
    case "portal": return role === "wash" && !crowd ? to(f.actor[0] + (lx - f.actor[0]) * 0.4, f.deckH + 1.2, f.actor[1]) : out;
    case "fingers": case "vee": case "pods": case "square": return role === "wash" ? to(lx * 1.2, 0, lz + 1.5) : to(lx * 1.3, 1.5, Math.max(lz + 4, f.front + 2));
    case "wall": case "portalSide": return to(lx * 1.1, 1.8, far);
    case "ladders": return role === "wash" || role === "bar" ? to(0, f.deckH + 1.2, lz + 0.4) : to(lx * 0.3, 1.8, far);
    case "delay": return to(0, 0.8, lz + 1);
    case "runway": return fw([Math.sign(lx) * 0.5, 1, 0]);
    case "front": if (show && (role !== "wash" || crowd)) return out;
      return to(f.actor[0] + (lx - f.actor[0]) * 0.35, f.deckH + 1.4, f.actor[1]);
    case "back": if (show && role !== "wash") return out;
      return role === "blinder" ? to(lx, 1.6, mid) : to(lx * 0.8, 0, f.front + 1);
    case "sides": return to(0, role === "blinder" ? 1.5 : 0, lz);
    case "center": return role === "blinder" ? [0, -1, 0] : to(lx * 1.4, 0, mid + (lz - mid) * 1.8);
    case "towers": return role === "wash" ? to(lx * 0.3, 0, Math.min(mid, f.front + 3)) : to(lx * 0.6, 1.5, mid);
    case "uplight": {
      const nx = Math.abs(p[0]) / room.w > Math.abs(p[2]) / room.d;
      // the wall is the one this line runs along
      const side = b.frame.yaw === 90 ? false : b.frame.yaw === 45 ? Math.abs(Math.abs(p[0]) - (room.w / 2 - 0.3)) < 0.01 && nx : true;
      return side ? [Math.sign(p[0]) * 0.15, 1, 0] : [0, 1, Math.sign(p[2]) * 0.15];
    }
    case "upBack": return fw([0, 1, -0.15]);
    case "floorFront": return fw([0, 1, -0.3]);
    case "corners": return to(0, 2.2, mid);
    default: return fw([0, 1, 0.5]);
  }
}

/** returns the units that found no free floor */
function placeUnits(b: Builder, zone: Zone, line: Line, units: Unit[], f: Focus, out: PlacedFixture[]): Unit[] {
  const rest: Unit[] = [];
  if (!units.length) return rest;
  const mixed = interleave(units), up = UPRIGHT.includes(zone);
  const list = up ? [...mixed.filter((u) => u.role !== "laser"), ...mixed.filter((u) => u.role === "laser")] : mixed;
  const L = Math.hypot(line.b[0] - line.a[0], line.b[1] - line.a[1], line.b[2] - line.a[2]);
  const tan: Vec3 = L > 1e-6 ? [(line.b[0] - line.a[0]) / L, (line.b[1] - line.a[1]) / L, (line.b[2] - line.a[2]) / L] : dirToWorld(b.frame, [1, 0, 0]);
  const total = list.reduce((s, u) => s + unitWidth(u), 0), tops = up ? list.filter((u) => u.role === "laser").reduce((s, u) => s + unitWidth(u), 0) : 0;
  const gap = Math.max(0, L - total) / Math.max(1, up ? list.filter((u) => u.role !== "laser").length : list.length);
  let at = 0;
  for (const [k0, u] of list.entries()) {
    const w = unitWidth(u), crowd = (b.doc.goal === "party" || b.doc.goal === "concert") && list.length >= 5 && Math.min(k0, list.length - 1 - k0) % 3 === 1;
    // far corners first, fog behind the stage line: pack from the start; everything else spreads
    const top = up && u.role === "laser";
    if (top) at = Math.max(at, L - tops);
    const s0 = zone === "corners" || top ? at + w / 2 : at + gap / 2 + w / 2;
    at += top ? w : zone === "corners" ? Math.max(w, (L - 0.4) / Math.max(1, list.length - 1 || 1)) : w + gap;
    let s = L > 0 ? clamp(s0, Math.min(w / 2, L / 2), Math.max(L - w / 2, L / 2)) : 0;
    let y = line.a[1];
    if (line.floor) {
      const yaw = Math.atan2(-tan[2], tan[0]) / DEG;
      const [dw, , dd] = u.spec.dims;
      const fp = u.role === "head" ? [Math.max(dw, dd), Math.max(dw, dd)] : [dw, Math.min(dd, 0.45)];
      let found = false;
      for (let k = 0; k <= Math.ceil(L / 0.1) * 2 && !found; k++) {
        const cand = s + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 0.1;
        if (cand < 0 || cand > L) continue;
        const r: Rect = { x: line.a[0] + tan[0] * cand, z: line.a[2] + tan[2] * cand, w: fp[0], d: fp[1], yaw };
        const sy = b.surface(r);
        if (sy == null || !b.free(r) || (u.role === "laser" && b.hidden(r))) continue;
        if (b.doc.floorLights === "no" && u.role !== "fog" && b.decks.length && sy === 0) continue;
        b.occ.push(r);
        s = cand;
        y = sy;
        found = true;
      }
      if (!found) {
        rest.push(u);
        continue;
      }
    }
    if (!line.floor) {
      // another line passes here: a bit further along this one
      const busy = (q: number) => out.some((o) => Math.hypot(line.a[0] + tan[0] * q - o.position[0], line.a[1] + tan[1] * q - o.position[1], line.a[2] + tan[2] * q - o.position[2]) < 0.2);
      for (let k = 1; k <= 12 && busy(s); k++) {
        const q = s + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.12;
        if (q >= 0 && q <= L && !busy(q)) s = q;
      }
    }
    const p: Vec3 = [r3(line.a[0] + tan[0] * s), r3(line.floor ? y : line.a[1] + tan[1] * s), r3(line.a[2] + tan[2] * s)];
    const dir = beamDir(b, zone, u.role, u, p, f, crowd, line.over);
    const dl = Math.hypot(...dir) || 1;
    let parent: number | undefined;
    if (line.parents.length) {
      let acc = 0;
      parent = line.parents[line.parents.length - 1];
      for (const i of line.parents) {
        acc += stageObjectSize("truss", b.stage[i].params)[0];
        if (s <= acc) {
          parent = i;
          break;
        }
      }
    }
    out.push({ itemId: u.item.id, position: p, rotation: aimEuler(dir, tan), dir: [dir[0] / dl, dir[1] / dl, dir[2] / dl], zone, ...(parent != null ? { parent } : {}) });
  }
  return rest;
}

// -------------------------------------------------------------------- one proposal

function frameFor(t: TemplateId, doc: PlannerDoc): Frame | null {
  const { w, d } = doc.room;
  if (t === "corner") return { x: -w / 2, z: -d / 2, yaw: 45 };
  if (t === "side") return Math.abs(w - d) < Math.min(w, d) * 0.15 ? null : { x: -w / 2, z: 0, yaw: 90 };
  return { x: 0, z: -d / 2, yaw: 0 };
}

function build(t: TemplateId, doc: PlannerDoc, specs: Map<string, FixtureSpec>, shift: number): { b: Builder; f: Focus; fixtures: PlacedFixture[] } | null {
  const frame = frameFor(t, doc), { room } = doc;
  if (!frame) return null;
  const units: Unit[][] = [];
  for (const item of doc.items) {
    if (item.kind !== "fixture") continue;
    const spec = specs.get(item.id);
    const role = spec && roleOf(spec.kind);
    if (spec && role) units.push(Array.from({ length: item.qty }, () => ({ item, spec, role })));
  }
  // first the scarce, position-critical effects, then the wash that fills whatever is left
  const prio: Role[] = ["fog", "laser", "effect", "head", "blinder", "bar", "wash"];
  units.sort((a, b) => prio.indexOf(a[0]?.role ?? "wash") - prio.indexOf(b[0]?.role ?? "wash"));

  const banned = new Set<Zone>();
  const caps = new Map<Zone, number>();
  for (let guard = 0; guard < 24; guard++) {
    const b = new Builder(doc, specs, frame, t);
    const f = b.focus(shift);
    b.resetPool();
    const onStage = doc.floorLights === "no";
    // without its floor positions the perimeter layout needs somewhere else for the rest
    const wanted: Zone[] = PLANS[t].zones.slice();
    if (onStage && t === "perimeter") wanted.push("back");
    const one = ONE.includes(t);
    if (doc.goal === "elegant" && !one) wanted.push("uplight", "upBack");
    // facing a stage nothing stands around the audience, unless it was asked for or there is nowhere else
    const bare = !doc.room.canHang && !doc.suggestRig && !b.pool.truss.length;
    if (!one && (doc.floorLights === "yes" || (bare && !onStage))) wanted.push(...AROUND);
    const zones = [...new Set(wanted)].filter((z) => !banned.has(z) && !(onStage && OFF_STAGE.includes(z)));
    const D = b.depth;
    const est = (z: Zone): number => {
      const cap = caps.get(z);
      if (cap != null) return cap;
      switch (z) {
        case "sides": case "corners": return Math.max(0, D - f.front - 1);
        case "uplight": return (t === "side" ? doc.room.w : doc.room.d) - 0.6;
        case "towerTop": return 0.95;
        case "towers": return Math.max(0, Math.min(3, doc.room.h - 0.9) * 0.7 - 0.25);
        case "fog": return 99;
        case "center": return Math.min(8, b.widthAt((f.front + D) / 2) - 1.3);
        case "floorBack": return b.widthAt(f.backZ) - 0.2;
        case "floorFront": return b.widthAt(f.front) - 0.6;
        case "fingers": case "vee": case "pods": case "square": case "wall": case "ladders": case "delay": case "runway": case "portalSide": return 40;
        case "upBack": return b.widthAt(0.3) - 0.6;
        default: return Math.max(0, b.widthAt(z === "back" || z === "mid" ? f.backZ + 0.25 : f.front + 1) - 0.7);
      }
    };
    const capNow = new Map<Zone, number>([...zones, "fog" as Zone].map((z) => [z, est(z)]));
    const { by, left } = assign(units, zones, capNow, doc.goal, doc.floorLights === "yes" && !one);

    // a truss for a single light is not worth it when there is anywhere else to put it
    const total = units.reduce((s, l) => s + l.length, 0);
    const lonely = zones.find((z) => HUNG.includes(z) && by.has(z) && by.get(z)!.flat().length < Math.min(PAIRED.includes(z) ? 4 : 2, total) && !doc.room.canHang && zones.some((o) => o !== z && HUNG.includes(o)));
    if (lonely) {
      banned.add(lonely);
      continue;
    }

    let retry = false;
    const built: { z: Zone; zb: ZoneBuild; lists: Unit[][] }[] = [];
    const towerLines = new Map<Zone, ZoneBuild>();
    for (const z of [...zones, "fog" as Zone]) {
      const lists = by.get(z);
      if (!lists) continue;
      const need = Math.max(...lists.map((l) => l.reduce((s, u) => s + unitWidth(u), 0)));
      const zb = b.zone(z, f, need, towerLines);
      if (!zb) {
        banned.add(z);
        retry = true;
        break;
      }
      const L = z === "towerTop" ? 0.95 : sideOf(zb.lines).reduce((s, l) => s + lineLen(l), 0) - (sideOf(zb.lines).length - 1) * 0.35;
      if (z !== "fog" && need > L + 0.02) {
        caps.set(z, L);
        retry = true;
        break;
      }
      built.push({ z, zb, lists });
    }
    if (retry) continue;

    // tables / generic objects before the floor lights so that both respect each other
    placeLoose(b, f);
    const fixtures: PlacedFixture[] = [];
    // fog first: it has to stay beside the stage
    built.sort((x, y) => (y.z === "fog" ? 1 : 0) - (x.z === "fog" ? 1 : 0));
    let rest: Unit[] = left.slice();
    for (const { z, zb, lists } of built) {
      if (one && z !== "fog") {
        // two rows: hanging, what lights faces and people; standing on it, first the lasers, that see over everybody
        const under = zb.lines[0], room0 = room.h - under.a[1] - 0.3, lift = trussSectionSize(b.stage[under.parents[0]].params.section);
        const over: Line = { ...under, a: [under.a[0], under.a[1] + lift, under.a[2]], b: [under.b[0], under.b[1] + lift, under.b[2]], over: true };
        const order: Role[] = ["wash", "effect", "head", "blinder", "bar", "laser"], len = lineLen(under);
        const queue = [...lists.flat(), ...rest.filter((u) => u.role !== "fog")].sort((x, y) => order.indexOf(x.role) - order.indexOf(y.role)), rows: Unit[][] = [[], []], used = [0, 0];
        rest = rest.filter((u) => u.role === "fog");
        const fits = (u: Unit, k: number): boolean => used[k] + unitWidth(u) <= len + 0.02 && (k === 0 || u.spec.dims[1] + 0.15 < room0);
        for (const u of queue) {
          const k = (u.role === "laser" ? [1, 0] : [0, 1]).find((q) => fits(u, q));
          if (k === undefined) { rest.push(u); continue; }
          rows[k].push(u);
          used[k] += unitWidth(u);
        }
        rest.push(...placeUnits(b, z, under, rows[0], f, fixtures), ...placeUnits(b, z, over, rows[1], f, fixtures));
        continue;
      }
      const sh = spread(lists, zb.lines);
      rest.push(...sh.rest);
      zb.lines.forEach((l, i) => rest.push(...placeUnits(b, z, l, sh.per[i], f, fixtures)));
    }
    // a truss also takes a second row on its other chord
    for (const { z, zb } of built) {
      if (one || !rest.length || !HUNG.includes(z)) continue;
      const row = zb.lines.map((l): Line => {
        const len = lineLen(l) || 1, ox = (-(l.b[2] - l.a[2]) / len) * 0.45, oz = ((l.b[0] - l.a[0]) / len) * 0.45;
        const side = Math.abs(l.a[0] + ox) < room.w / 2 - 0.2 && Math.abs(l.a[2] + oz) < room.d / 2 - 0.2 && Math.abs(l.b[0] + ox) < room.w / 2 - 0.2 && Math.abs(l.b[2] + oz) < room.d / 2 - 0.2 ? 1 : -1;
        return { ...l, a: [l.a[0] + ox * side, l.a[1], l.a[2] + oz * side], b: [l.b[0] + ox * side, l.b[1], l.b[2] + oz * side] };
      });
      const take: Unit[][] = row.map(() => []), used = row.map(() => 0), over: Unit[] = [];
      for (const u of rest) {
        const w = unitWidth(u);
        let k = -1;
        for (let i = 0; i < row.length; i++) if (u.role !== "fog" && used[i] + w <= lineLen(row[i]) && (k < 0 || used[i] < used[k] - 1e-9)) k = i;
        if (k < 0) over.push(u);
        else { take[k].push(u); used[k] += w; }
      }
      row.forEach((l, i) => over.push(...placeUnits(b, z, l, take[i], f, fixtures)));
      rest = over;
    }
    // whatever found its spot taken goes to any other free floor position, alternating sides
    for (const z of ["floorFront", "corners", "uplight", "upBack", "floorBack"] as Zone[]) {
      if (one || !rest.length) break;
      if ((onStage && OFF_STAGE.includes(z)) || (AROUND.includes(z) && !zones.includes(z)) || (z === "upBack" && STAGED.includes(doc.goal))) continue;
      const lines = b.zone(z, f, 0, towerLines)?.lines ?? [];
      const split = lines.map((_, i) => rest.filter((_, k) => k % lines.length === i));
      if (lines.length) rest = lines.flatMap((l, i) => placeUnits(b, z, l, split[i], f, fixtures));
    }
    rest.forEach((u) => b.miss(u.item.id));
    return { b, f, fixtures };
  }
  return null;
}

/** world rectangle of the audience area */
function audience(b: Builder, f: Focus): Rect | null {
  const { room } = b.doc;
  let x0 = -room.w / 2 + 0.7, x1 = room.w / 2 - 0.7, z0 = -room.d / 2 + 0.7, z1 = room.d / 2 - 0.7;
  if (b.frame.yaw === 45) {
    const k = f.front * Math.SQRT1_2 + 0.8;
    x0 = -room.w / 2 + k;
    z0 = -room.d / 2 + k;
  } else if (b.frame.yaw === 90) x0 = -room.w / 2 + f.front + 0.9;
  else z0 = -room.d / 2 + f.front + 0.9;
  return x1 - x0 < 1 || z1 - z0 < 1 ? null : { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, yaw: 0 };
}

/** tables and other loose objects: a grid in the audience for seated goals, along the walls otherwise */
function placeLoose(b: Builder, f: Focus): void {
  const { room, goal } = b.doc;
  const seated = goal === "elegant" || goal === "speech";
  const aud = audience(b, f);
  const list = b.items("box", "cylinder", "stairs").flatMap((item) => Array.from({ length: item.qty }, () => item));
  const tables = list.filter((i) => i.type !== "stairs");
  let k = 0;
  const cols = aud ? Math.max(1, Math.min(tables.length, Math.round(Math.sqrt((tables.length * aud.w) / aud.d)))) : 1;
  const rows = Math.ceil(tables.length / cols);
  for (const item of list) {
    const [w, , d] = stageObjectSize(item.type, item.params);
    const tries: Rect[] = [];
    if (item.type === "stairs") {
      const deck = b.decks[0];
      if (deck) for (const s of [-1, 1]) for (const e of [0.3, 0, -0.3]) tries.push(b.rect(f.actor[0] + s * (deck.r.w / 2 - w / 2) + e * 0, f.front + d / 2 + 0.01, w, d));
    } else if (aud) {
      const inRow = Math.min(cols, tables.length - Math.floor(k / cols) * cols);
      const gx = aud.x + (((k % cols) + 0.5) / inRow - 0.5) * aud.w;
      const gz = aud.z + ((Math.floor(k / cols) + 0.5) / rows - 0.5) * aud.d;
      k++;
      if (seated) for (let r = 0; r <= 8; r++) for (let a = 0; a < (r ? 8 : 1); a++) tries.push({ x: gx + Math.cos((a * Math.PI) / 4) * r * 0.25, z: gz + Math.sin((a * Math.PI) / 4) * r * 0.25, w, d, yaw: 0 });
      for (let q = 0; q <= 24; q++) {
        const z = aud.z + aud.d / 2 - d / 2 - (q / 24) * (aud.d - d);
        for (const s of k % 2 ? [-1, 1] : [1, -1]) tries.push({ x: s * (room.w / 2 - w / 2 - 0.65), z, w, d, yaw: 0 });
      }
    }
    const r = tries.find((q) => b.free(q) && b.surface(q) === 0);
    if (r) b.put(item, item.type, item.params, r, 0);
    else b.miss(item.id);
  }
}

function measure(t: TemplateId, b: Builder, f: Focus, fixtures: PlacedFixture[], doc: PlannerDoc, specs: Map<string, FixtureSpec>): Proposal {
  const { room, goal } = doc;
  const role = (p: PlacedFixture) => roleOf(specs.get(p.itemId)!.kind)!;
  const lights = fixtures.filter((p) => role(p) !== "fog");

  // free floor + light coverage on a grid in front of the stage
  const step = Math.max(0.25, Math.sqrt((room.w * room.d) / 1200));
  const [ox, , oz] = dirToWorld(b.frame, [0, 0, 1]);
  const pools: { x: number; z: number; r: number }[] = [];
  for (const p of lights) {
    const s = specs.get(p.itemId)!;
    // a head over the stage or behind it also reaches the people in front
    if (s.movable && ["back", "mid", "wall", "portal", "floorBack", "towers", "towerTop", "vee", "pods"].includes(p.zone)) pools.push({ x: p.position[0] * 1.15 + ox * clamp(room.d * 0.3, 3, 9), z: p.position[2] + oz * clamp(room.d * 0.3, 3, 9), r: 2.2 });
    if (s.movable) pools.push({ x: p.position[0], z: p.position[2], r: p.dir[1] < -0.5 ? clamp(p.position[1] * 0.9, 1.5, 5) : 1.8 });
    else if (p.dir[1] < -0.12) {
      const len = p.position[1] / -p.dir[1];
      pools.push({ x: p.position[0] + p.dir[0] * len, z: p.position[2] + p.dir[2] * len, r: clamp(len * Math.tan((Math.max(12, s.beam) / 2) * DEG) * 1.2, 0.5, 6) });
    } else if (role(p) === "blinder" || role(p) === "effect") pools.push({ x: p.position[0] + p.dir[0] * 2.5, z: p.position[2] + p.dir[2] * 2.5, r: 2 });
  }
  let cells = 0, freeCells = 0, lit = 0;
  for (let x = -room.w / 2 + step / 2; x < room.w / 2; x += step) {
    for (let z = -room.d / 2 + step / 2; z < room.d / 2; z += step) {
      cells++;
      if ((x - b.frame.x) * ox + (z - b.frame.z) * oz < f.front + 0.3) continue;
      const q: Rect = { x, z, w: 0.02, d: 0.02, yaw: 0 };
      if (b.occ.some((o) => overlaps(o, q)) || b.decks.some((o) => overlaps(o.r, q)) || b.obstacles.some((o) => overlaps(o, q))) continue;
      freeCells++;
      if (pools.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 <= c.r * c.r)) lit++;
    }
  }
  const space = clamp((cells ? freeCells / cells : 0) / 0.85, 0, 1);
  const coverage = freeCells ? lit / freeCells : 0;

  const show = lights.filter((p) => role(p) !== "wash");
  const zonesUsed = new Set(show.map((p) => p.zone));
  const impact = show.length ? clamp((show.reduce((s, p) => s + ZONE_IMPACT[p.zone as Zone], 0) / show.length) * 0.75 + Math.min(3, zonesUsed.size) * 0.083, 0, 1) : 0;

  // usable front light: hits the performer from the front at a flattering 20..65 degrees
  const [ax, az] = toWorld(b.frame, f.actor[0], f.actor[1]);
  let frontLight = 0;
  for (const p of lights) {
    const r = role(p);
    if (r !== "wash" && r !== "head") continue;
    const dx = p.position[0] - ax, dz = p.position[2] - az, dy = p.position[1] - (f.deckH + 1.6);
    const fwd = dx * ox + dz * oz;
    const flat = Math.hypot(dx, dz);
    if (fwd <= 0.3 || (p.zone !== "front" && p.zone !== "sides" && p.zone !== "center" && p.zone !== "towers" && p.zone !== "portal" && p.zone !== "portalSide" && p.zone !== "ladders" && p.zone !== "fingers")) continue;
    const el = Math.atan2(dy, flat) / DEG;
    const face = fwd / (flat || 1);
    frontLight += face * (el >= 20 && el <= 65 ? 1 : el > 5 && el < 75 ? 0.6 : 0.25) * (p.zone === "front" || p.zone === "portal" ? 1 : p.zone === "towers" || p.zone === "ladders" || p.zone === "portalSide" ? 0.35 : 0.5);
  }
  const visibility = clamp(frontLight / 3.5, 0, 1);

  const amb = lights.filter((p) => role(p) === "wash" || role(p) === "bar");
  const wallLit = amb.filter((p) => p.zone === "uplight" || p.zone === "upBack").length;
  const ambience = amb.length ? clamp((wallLit / amb.length) * 0.6 + Math.min(1, (wallLit * 2) / ((room.w + room.d) * 2 * 0.6)) * 0.4 + (amb.some((p) => p.zone === "sides") ? 0.1 : 0), 0, 1) : 0;

  const rigPieces = b.stage.filter((s) => s.type === "truss" || s.type === "truss-tower");
  const hung = fixtures.filter((p) => HUNG.includes(p.zone as Zone));
  const ease = clamp(1 - rigPieces.length * 0.07 - rigPieces.filter((s) => s.suggested).length * 0.05 - (fixtures.length ? (hung.length / fixtures.length) * 0.25 : 0), 0, 1);

  const metrics: Record<MetricId, number> = { coverage, impact, space, ease, visibility, ambience };
  const w: Partial<Record<MetricId, number>> = { ...GOAL_WEIGHTS[goal] };
  if (doc.priority !== "balanced") w[doc.priority] = (w[doc.priority] ?? 0) + 0.6;
  // a rating nothing in the inventory can influence should not drag every proposal down
  if (!amb.length) delete w.ambience;
  if (!show.length) delete w.impact;
  if (!lights.length) delete w.coverage, delete w.visibility;
  const keys = Object.keys(w) as MetricId[];
  const sum = keys.reduce((s, k) => s + w[k]!, 0) || 1;
  let score = keys.reduce((s, k) => s + w[k]! * metrics[k], 0) / sum;

  // ---- warnings and penalties
  const warnings = b.warnings.slice();
  const missing = Object.values(b.unplaced).reduce((s, n) => s + n, 0);
  const rigItems = new Set(doc.items.filter((i) => i.kind === "stage" && (i.type === "truss" || i.type === "truss-tower")).map((i) => i.id));
  const all = doc.items.filter((i) => !rigItems.has(i.id)).reduce((s, i) => s + i.qty, 0);
  if (missing) {
    warnings.unshift({ key: "unplaced", vars: { n: missing } });
    score *= 1 - 0.7 * (missing / Math.max(1, all));
  }
  if (f.collisions) {
    warnings.unshift({ key: "obstacle" });
    score *= 0.6;
  }
  let low = Infinity;
  for (const p of hung) {
    const under = b.surface({ x: p.position[0], z: p.position[2], w: 0.02, d: 0.02, yaw: 0 }) ?? 0;
    low = Math.min(low, p.position[1] - specs.get(p.itemId)!.dims[1] - under);
  }
  if (low < 2.1) {
    warnings.push({ key: "lowRig", vars: { h: low.toFixed(1) } });
    score *= 0.85;
    if (room.h <= 4 && room.w * room.d >= 150) warnings.push({ key: "lowRoom", vars: { h: room.h } });
  }
  if (lights.some((p) => role(p) === "laser")) warnings.push({ key: "laser" });
  if ((goal === "speech" || goal === "stream") && lights.length && visibility < 0.25) warnings.push({ key: "noFrontLight" });
  if (doc.floorLights === "yes" && lights.length > 1 && !lights.some((p) => OFF_STAGE.includes(p.zone as Zone))) warnings.push({ key: "noFloor" });
  const spare = b.pool.truss.length + b.pool.towers.length;
  if (spare) {
    warnings.push({ key: "unusedRig", vars: { n: spare } });
    // prefer layouts that use the rig people already have
    score *= 1 - 0.12 * (spare / (spare + rigPieces.filter((s) => !s.suggested).length));
  }

  if (doc.showCrowd && CROWD_DENSITY[goal] > 0) {
    const a = audience(b, f);
    const g = b.tongue, people = (x: number, z: number, w: number, d: number) => { if (w > 0.8 && d > 0.8) b.stage.push({ type: "crowd", params: { w: r3(w), d: r3(d), density: CROWD_DENSITY[goal] }, position: [r3(x), 0, r3(z)], rotation: [0, b.frame.yaw, 0], suggested: true }); };
    if (a && g) {
      // the audience stands at both sides of the runway and at its end
      const z0 = a.z - a.d / 2, tip = b.frame.z + g.z1 + 0.6, k = g.w / 2 + 0.5;
      for (const e of [-1, 1]) { const from = g.x * e + k, w = a.w / 2 - from; people(e * (from + w / 2), (z0 + tip) / 2, w, tip - z0); }
      people(a.x, (tip + a.z + a.d / 2) / 2, a.w, a.z + a.d / 2 - tip);
    } else if (a) people(a.x, a.z, a.w, a.d);
  }
  // a rotated crowd block swaps its sides so that it still fills the same area
  const crowd = b.stage[b.stage.length - 1];
  if (crowd?.type === "crowd" && b.frame.yaw === 90) crowd.params = { ...crowd.params, w: crowd.params.d, d: crowd.params.w };
  if (crowd?.type === "crowd" && b.frame.yaw === 45) crowd.rotation = [0, 0, 0];

  // left-to-right numbering
  fixtures.sort((p, q) => p.position[0] - q.position[0] || p.position[2] - q.position[2] || p.position[1] - q.position[1]);
  return {
    template: t,
    score: clamp(score, 0, 1),
    metrics,
    keyMetrics: keys.sort((x, y) => w[y]! - w[x]!).slice(0, 3),
    stage: b.stage,
    fixtures,
    unplaced: b.unplaced,
    extras: b.extras,
    warnings,
    freeArea: r3(freeCells * (room.w * room.d) / Math.max(1, cells)),
    hungWeight: r3(hung.reduce((s, p) => s + specs.get(p.itemId)!.weight, 0)),
  };
}

/** signature to drop proposals that ended up being the same layout */
function signature(p: Proposal): string {
  return JSON.stringify([p.stage.map((s) => [s.type, s.position]), p.fixtures.map((f) => [f.itemId, f.position])]);
}

/** how alike two proposals look, 0..1: the same share of lights in the same places */
function alike(a: Proposal, b: Proposal): number {
  const share = (p: Proposal) => { const m = new Map<string, number>(); for (const f of p.fixtures) m.set(f.zone, (m.get(f.zone) ?? 0) + 1 / p.fixtures.length); return m; };
  const x = share(a), y = share(b);
  let s = 0;
  for (const [z, v] of x) s += Math.min(v, y.get(z) ?? 0);
  return s;
}

/** proposals for the document: the best first, then the best among those that look different from the ones before */
export function propose(doc: PlannerDoc, specs: Map<string, FixtureSpec>, max = 8): Proposal[] {
  if (!doc.items.some((i) => i.qty > 0)) return [];
  // asking for one truss is asking for a truss, whether there is one in the list or not
  if (doc.oneTruss && !doc.suggestRig && !doc.items.some((i) => i.kind === "stage" && i.type === "truss" && i.qty > 0)) doc = { ...doc, suggestRig: true };
  const out: Proposal[] = [];
  for (const t of Object.keys(PLANS) as TemplateId[]) {
    const { goals, key } = PLANS[t];
    if (!goals.includes(doc.goal) || ONE.includes(t) !== !!doc.oneTruss) continue;
    let best: Proposal | null = null;
    // slide the stage sideways only when something is in the way
    for (const shift of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.5, -2.5]) {
      if (t === "corner" && shift) break;
      const r = build(t, doc, specs, shift);
      if (!r) continue;
      const hit = r.f.collisions > 0;
      // without its own thing it is just another frontal
      if (key.length && r.fixtures.filter((x) => key.includes(x.zone as Zone)).length < Math.max(2, r.fixtures.length * 0.12)) break;
      const p = measure(t, r.b, r.f, r.fixtures, doc, specs);
      if (!best || p.score > best.score + 0.02) best = p;
      if (!hit) break;
    }
    if (best) out.push(best);
  }
  // a layout that leaves much more of the equipment out than the others does not suit this room
  const outside = (p: Proposal) => { const n = Object.values(p.unplaced).reduce((q, v) => q + v, 0); return n / Math.max(1, n + p.fixtures.length); };
  const least = Math.min(1, ...out.map(outside));
  const seen = new Set<string>(), left = out.filter((p) => outside(p) <= least + 0.2 && !seen.has(signature(p)) && !!seen.add(signature(p))), picked: Proposal[] = [];
  while (left.length && picked.length < max) {
    const worth = (p: Proposal) => p.score - 0.3 * Math.max(0, ...picked.map((q) => alike(p, q)));
    left.sort((a, b) => worth(b) - worth(a));
    picked.push(left.shift()!);
  }
  return picked;
}
