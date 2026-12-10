/**
 * DMX patch helpers: channel occupancy, conflicts, free address search, FIDs.
 */
import type { FixtureProfile } from "../core/profile/types.ts";
import type { Fixture } from "../show/types.ts";
import { fixtureFootprint } from "./profiles.ts";

export type Occupancy = Map<number, Uint8Array>; // universe -> 513 slots (1-based), 1 = used

export function buildOccupancy(fixtures: Fixture[], profiles: Map<string, FixtureProfile>, exclude?: Set<string>): Occupancy {
  const occ: Occupancy = new Map();
  for (const f of fixtures) {
    if (f.universe <= 0 || exclude?.has(f.id)) continue;
    const fp = fixtureFootprint(f, profiles);
    let u = occ.get(f.universe);
    if (!u) occ.set(f.universe, (u = new Uint8Array(513)));
    for (let c = f.address; c < f.address + fp && c <= 512; c++) u[c] = 1;
  }
  return occ;
}

function isFree(u: Uint8Array | undefined, addr: number, fp: number): boolean {
  if (addr + fp - 1 > 512) return false;
  if (!u) return true;
  for (let c = addr; c < addr + fp; c++) if (u[c]) return false;
  return true;
}

function mark(occ: Occupancy, universe: number, addr: number, fp: number) {
  let u = occ.get(universe);
  if (!u) occ.set(universe, (u = new Uint8Array(513)));
  for (let c = addr; c < addr + fp && c <= 512; c++) u[c] = 1;
}

/**
 * Allocate `count` consecutive patches of `footprint` channels starting the search at
 * (universe, address). Fixtures never straddle universes. Mutates `occ`.
 */
export function allocateAddresses(occ: Occupancy, footprint: number, count: number, universe = 1, address = 1): { universe: number; address: number }[] {
  const out: { universe: number; address: number }[] = [];
  const fp = Math.max(1, Math.min(512, footprint));
  let u = Math.max(1, universe);
  let a = Math.max(1, address);
  let guard = 0;
  while (out.length < count && guard++ < 1_000_000) {
    if (a + fp - 1 > 512) {
      u++;
      a = 1;
      continue;
    }
    if (isFree(occ.get(u), a, fp)) {
      out.push({ universe: u, address: a });
      mark(occ, u, a, fp);
      a += fp;
    } else a++;
  }
  return out;
}

/** first free (universe, address) where `count` fixtures of `footprint` fit, for display */
export function firstFreeAddress(fixtures: Fixture[], profiles: Map<string, FixtureProfile>, footprint: number, count = 1): { universe: number; address: number } {
  const occ = buildOccupancy(fixtures, profiles);
  return allocateAddresses(occ, footprint, Math.max(1, count))[0] ?? { universe: 1, address: 1 };
}

export interface PatchIssue {
  /** fixtures overlapping another fixture */
  overlap: Set<string>;
  /** fixtures whose footprint exceeds channel 512 */
  overflow: Set<string>;
  /** universe -> channel -> number of fixtures using it (only channels used by >1) */
  conflictChannels: Map<number, Set<number>>;
}

export function findPatchIssues(fixtures: Fixture[], profiles: Map<string, FixtureProfile>): PatchIssue {
  const owners = new Map<number, Int32Array>(); // universe -> owner index+1 (or -1 conflict)
  const overlap = new Set<string>();
  const overflow = new Set<string>();
  const conflictChannels = new Map<number, Set<number>>();
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    if (f.universe <= 0) continue;
    const fp = fixtureFootprint(f, profiles);
    if (f.address < 1 || f.address + fp - 1 > 512) overflow.add(f.id);
    let o = owners.get(f.universe);
    if (!o) owners.set(f.universe, (o = new Int32Array(513)));
    for (let c = Math.max(1, f.address); c < f.address + fp && c <= 512; c++) {
      const prev = o[c];
      if (prev === 0) o[c] = i + 1;
      else {
        overlap.add(f.id);
        if (prev > 0) overlap.add(fixtures[prev - 1].id);
        else {
          // already a conflict: find every owner lazily below
        }
        let s = conflictChannels.get(f.universe);
        if (!s) conflictChannels.set(f.universe, (s = new Set()));
        s.add(c);
        o[c] = -1;
      }
    }
  }
  // fixtures touching a conflicted channel (third+ owners)
  if (conflictChannels.size) {
    for (const f of fixtures) {
      const s = conflictChannels.get(f.universe);
      if (!s) continue;
      const fp = fixtureFootprint(f, profiles);
      for (let c = f.address; c < f.address + fp; c++) if (s.has(c)) { overlap.add(f.id); break; }
    }
  }
  return { overlap, overflow, conflictChannels };
}

/** check one prospective patch against the other fixtures; returns conflicting fixture names */
export function conflictsFor(fixtures: Fixture[], profiles: Map<string, FixtureProfile>, selfIds: Set<string>, universe: number, address: number, footprint: number): Fixture[] {
  if (universe <= 0) return [];
  const out: Fixture[] = [];
  const end = address + footprint - 1;
  for (const f of fixtures) {
    if (selfIds.has(f.id) || f.universe !== universe) continue;
    const fe = f.address + fixtureFootprint(f, profiles) - 1;
    if (f.address <= end && fe >= address) out.push(f);
  }
  return out;
}

export function nextFreeFid(fixtures: Fixture[], count = 1, from?: number): number {
  const used = new Set(fixtures.map((f) => f.fid));
  let start = from ?? (fixtures.length ? Math.max(...fixtures.map((f) => f.fid)) + 1 : 1);
  for (let guard = 0; guard < 100000; guard++, start++) {
    let ok = true;
    for (let k = 0; k < count; k++) if (used.has(start + k)) { ok = false; break; }
    if (ok) return start;
  }
  return start;
}

/** format "U.AAA" (e.g. 1.001) */
export function fmtAddr(universe: number, address: number): string {
  if (universe <= 0) return "—";
  return universe + "." + String(address).padStart(3, "0");
}

/** stable pleasant colour for a fixture index / id (patch map) */
export function hueColor(i: number, s = 62, l = 52): string {
  const h = (i * 137.508) % 360;
  return `hsl(${h.toFixed(0)} ${s}% ${l}%)`;
}
