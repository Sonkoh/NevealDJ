/** Shared helpers for engine/codec tests. */
import { A, L_STRIDE, V_STRIDE, ATTR_DEFAULTS } from "../../src/core/attributes.ts";
import { buildLayout } from "../../src/core/layout.ts";
import type { PatchLayout } from "../../src/core/layout.ts";
import { compileCodec } from "../../src/core/codec/index.ts";
import type { FixtureCodec } from "../../src/core/codec/index.ts";
import { parseOfl } from "../../src/core/profile/ofl.ts";
import { BUILTIN_PROFILES } from "../../src/core/profile/builtin.ts";
import type { FixtureProfile } from "../../src/core/profile/types.ts";
import type { Fixture } from "../../src/show/types.ts";

let n = 0;
export function makeFixture(profileId: string, mode: string, address = 1, universe = 1, extra: Partial<Fixture> = {}): Fixture {
  n++;
  return {
    id: `fx${n}`,
    fid: n,
    name: `Fixture ${n}`,
    profileId,
    mode,
    universe,
    address,
    transform: { position: [n % 10, 5, 0], rotation: [0, 0, 0] },
    ...extra,
  };
}

export function profileMap(raw: Record<string, unknown> = BUILTIN_PROFILES): Map<string, FixtureProfile> {
  const m = new Map<string, FixtureProfile>();
  for (const [id, r] of Object.entries(raw)) m.set(id, parseOfl(id, r));
  return m;
}

/** single fixture rig: logical/visual arrays + codec + dmx buffer */
export interface Rig {
  layout: PatchLayout;
  codec: FixtureCodec;
  logical: Float32Array;
  visual: Float32Array;
  dmx: Uint8Array;
  /** encode then decode */
  run(): void;
  set(attr: number, value: number, element?: number): void;
  vis(v: number, element?: number): number;
  ch(offset: number): number;
}

export function rig(profileId: string, mode?: string, extra: Partial<Fixture> = {}, raw?: unknown): Rig {
  const profiles = profileMap(raw ? { [profileId]: raw } : BUILTIN_PROFILES);
  const p = profiles.get(profileId)!;
  const f = makeFixture(profileId, mode ?? p.modes[0].name, 1, 1, extra);
  const layout = buildLayout([f], profiles);
  const lf = layout.fixtures[0];
  const codec = compileCodec(lf, f);
  const logical = new Float32Array(layout.elementCount * L_STRIDE);
  for (let e = 0; e < layout.elementCount; e++) {
    logical.set(ATTR_DEFAULTS, e * L_STRIDE);
    if (e > 0) logical[e * L_STRIDE + A.Dimmer] = 1;
  }
  const visual = new Float32Array(layout.elementCount * V_STRIDE);
  const dmx = new Uint8Array(512);
  return {
    layout,
    codec,
    logical,
    visual,
    dmx,
    run() {
      codec.encode(logical, dmx, 0);
      codec.decode(dmx, 0, visual);
    },
    set(attr, value, element = 0) {
      logical[element * L_STRIDE + attr] = value;
    },
    vis(v, element = 0) {
      return visual[element * V_STRIDE + v];
    },
    ch(offset) {
      return dmx[offset];
    },
  };
}

export const near = (a: number, b: number, eps = 0.02): boolean => Math.abs(a - b) <= eps;
