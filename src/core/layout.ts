import type { FixtureProfile, ProfileMode } from "./profile/types.ts";
import type { Fixture } from "../show/types.ts";

/**
 * Deterministic mapping fixture -> dense element range. Built identically on the main thread and
 * in the engine worker from (fixtures, profiles), so element indices can be exchanged as ints.
 */
export interface LayoutFixture {
  index: number; // index in layout.fixtures (== index in show.fixtures)
  id: string;
  fid: number;
  profile: FixtureProfile;
  mode: ProfileMode;
  /** first global element index of this fixture; element k of the fixture = elementBase + k */
  elementBase: number;
  elementCount: number;
  universe: number;
  address: number;
}

export interface PatchLayout {
  fixtures: LayoutFixture[];
  byId: Map<string, LayoutFixture>;
  elementCount: number;
  /** element -> fixture index */
  elementFixture: Int32Array;
  /** sorted list of universes in use (1-based) */
  universes: number[];
}

export function buildLayout(fixtures: Fixture[], profiles: Map<string, FixtureProfile>): PatchLayout {
  const out: LayoutFixture[] = [];
  const byId = new Map<string, LayoutFixture>();
  let base = 0;
  const unis = new Set<number>();
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    const profile = profiles.get(f.profileId);
    if (!profile) throw new Error(`Missing profile ${f.profileId} for fixture ${f.name}`);
    const mode = profile.modes.find((m) => m.name === f.mode) ?? profile.modes[0];
    const lf: LayoutFixture = {
      index: i,
      id: f.id,
      fid: f.fid,
      profile,
      mode,
      elementBase: base,
      elementCount: Math.max(1, mode.elementCount),
      universe: f.universe,
      address: f.address,
    };
    base += lf.elementCount;
    if (f.universe > 0) unis.add(f.universe);
    out.push(lf);
    byId.set(f.id, lf);
  }
  const elementFixture = new Int32Array(base);
  for (const lf of out) elementFixture.fill(lf.index, lf.elementBase, lf.elementBase + lf.elementCount);
  return { fixtures: out, byId, elementCount: base, elementFixture, universes: [...unis].sort((a, b) => a - b) };
}
