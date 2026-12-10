/**
 * Parsed profile access for the UI (cached by profilesFromShow from the engine module).
 */
import { useMemo } from "react";
import { useApp } from "./store.ts";
import { profilesFromShow } from "../core/profile/library.ts";
import type { FixtureProfile, ProfileMode } from "../core/profile/types.ts";
import type { Fixture } from "../show/types.ts";

let lastRaw: Record<string, unknown> | null = null;
let lastMap: Map<string, FixtureProfile> = new Map();

/** parsed profiles of the current show (memoized by the raw profiles object reference) */
export function getProfiles(raw: Record<string, unknown> = useApp.getState().show.profiles): Map<string, FixtureProfile> {
  if (raw !== lastRaw) {
    try {
      lastMap = profilesFromShow(raw);
    } catch (e) {
      console.error("[profiles] parse failed", e);
      lastMap = new Map();
    }
    lastRaw = raw;
  }
  return lastMap;
}

export function useProfiles(): Map<string, FixtureProfile> {
  const raw = useApp((s) => s.show.profiles);
  return useMemo(() => getProfiles(raw), [raw]);
}

export function fixtureMode(f: Fixture, profiles: Map<string, FixtureProfile>): ProfileMode | null {
  const p = profiles.get(f.profileId);
  if (!p) return null;
  return p.modes.find((m) => m.name === f.mode) ?? p.modes[0] ?? null;
}

export function fixtureFootprint(f: Fixture, profiles: Map<string, FixtureProfile>): number {
  return fixtureMode(f, profiles)?.channelCount ?? 1;
}

/** best default mode: most elements (pixel control), then most channels (16-bit, all features) */
export function bestMode(p: FixtureProfile): ProfileMode {
  let best = p.modes[0];
  for (const m of p.modes) {
    if (m.elementCount > best.elementCount || (m.elementCount === best.elementCount && m.channelCount > best.channelCount)) best = m;
  }
  return best;
}

export function profileLabel(p: FixtureProfile | undefined): string {
  if (!p) return "?";
  return p.manufacturer ? p.manufacturer + " " + p.name : p.name;
}

/** icon name for a fixture visual kind */
export function kindIcon(kind: string | undefined): string {
  switch (kind) {
    case "moving-head":
      return "movinghead";
    case "scanner":
      return "movinghead";
    case "par":
    case "dimmer":
      return "par";
    case "wash-bar":
    case "pixel-bar":
      return "pixelbar";
    case "matrix":
    case "blinder":
      return "blinder";
    case "strobe":
      return "strobe";
    case "laser":
      return "laser";
    case "smoke":
    case "hazer":
      return "fog";
    case "screen":
      return "screen";
    case "flower":
      return "sun";
    default:
      return "fixture";
  }
}
