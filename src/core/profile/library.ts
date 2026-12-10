/**
 * Fixture library access (main thread).
 *  - `loadLibraryIndex()` fetches the bundled OFL index (public/library/index.json, built by
 *    scripts/build-library.mjs).
 *  - `loadRawProfile(id)` returns raw OFL JSON for a built-in ("neveal:...") or library ("ofl:man/key") id.
 *  - `profilesFromShow(raw)` parses a show's embedded raw profiles, cached per raw object so repeated
 *    calls with the same show document are cheap.
 */
import { BUILTIN_PROFILES } from "./builtin.ts";
import { parseOfl } from "./ofl.ts";
import type { FixtureProfile, LibraryEntry } from "./types.ts";

const LIB_BASE = "/library/";

let indexPromise: Promise<LibraryEntry[]> | null = null;
const rawCache = new Map<string, Promise<unknown>>();

/** The bundled library index (fetched once). Built-in Neveal profiles are not included. */
export function loadLibraryIndex(): Promise<LibraryEntry[]> {
  if (!indexPromise) {
    indexPromise = fetch(LIB_BASE + "index.json")
      .then((r) => {
        if (!r.ok) throw new Error(`library index: HTTP ${r.status}`);
        return r.json() as Promise<LibraryEntry[]>;
      })
      .catch((e: unknown) => {
        indexPromise = null; // allow retry
        throw e;
      });
  }
  return indexPromise;
}

/** Index-like entries for the built-in profiles (for pickers that list both). */
export function builtinEntries(): LibraryEntry[] {
  return Object.entries(BUILTIN_PROFILES).map(([id, raw]) => {
    const p = parseOfl(id, raw);
    const key = id.slice("neveal:".length);
    return {
      id,
      manufacturer: p.manufacturer,
      manKey: "neveal",
      key,
      name: p.name,
      categories: p.categories,
      modes: p.modes.map((m) => ({ name: m.name, channels: m.channelCount })),
      path: "",
    };
  });
}

/** Raw OFL JSON for a profile id ("neveal:<key>" built-in, or "ofl:<man>/<key>"). */
export function loadRawProfile(id: string): Promise<unknown> {
  const builtin = BUILTIN_PROFILES[id];
  if (builtin) return Promise.resolve(builtin);
  const m = /^ofl:([a-z0-9-]+)\/([a-z0-9._-]+)$/i.exec(id);
  if (!m) return Promise.reject(new Error(`Unknown profile id ${id}`));
  let p = rawCache.get(id);
  if (!p) {
    p = fetch(`${LIB_BASE}ofl/${m[1]}/${m[2]}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`profile ${id}: HTTP ${r.status}`);
        return r.json() as Promise<unknown>;
      })
      .catch((e: unknown) => {
        rawCache.delete(id);
        throw e;
      });
    rawCache.set(id, p);
  }
  return p;
}

// parse cache: raw object identity -> parsed profile (raw objects in a show are immutable)
const parsed = new WeakMap<object, Map<string, FixtureProfile>>();

/** Parse (cached) every raw profile of a show. */
export function profilesFromShow(raw: Record<string, unknown>): Map<string, FixtureProfile> {
  const out = new Map<string, FixtureProfile>();
  for (const id in raw) out.set(id, parseCached(id, raw[id]));
  return out;
}

/** Parse one raw profile with caching by object identity. */
export function parseCached(id: string, raw: unknown): FixtureProfile {
  if (typeof raw !== "object" || raw === null) return parseOfl(id, raw);
  let byId = parsed.get(raw);
  if (!byId) {
    byId = new Map();
    parsed.set(raw, byId);
  }
  let p = byId.get(id);
  if (!p) {
    p = parseOfl(id, raw);
    byId.set(id, p);
  }
  return p;
}
