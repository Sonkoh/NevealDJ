/**
 * Parser tests: every bundled OFL fixture must parse without failure and produce a coherent profile.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseOfl } from "../../src/core/profile/ofl.ts";
import { BUILTIN_PROFILES } from "../../src/core/profile/builtin.ts";
import type { FixtureProfile, LibraryEntry } from "../../src/core/profile/types.ts";

const libDir = join(import.meta.dirname, "..", "..", "public", "library");

function checkProfile(p: FixtureProfile): string | null {
  if (!p.modes.length) return "no modes";
  for (const m of p.modes) {
    if (m.elementCount < 1) return `mode ${m.name}: elementCount < 1`;
    for (const c of m.channels) {
      if (c.offset < 0 || c.offset >= m.channelCount) return `mode ${m.name}: channel ${c.name} offset out of footprint`;
      for (const f of c.fine) if (f < 0 || f >= m.channelCount) return `mode ${m.name}: fine offset out of footprint`;
      if (c.maxValue !== Math.pow(256, 1 + c.fine.length) - 1) return `mode ${m.name}: bad maxValue on ${c.name}`;
      if (c.element >= m.elementCount) return `mode ${m.name}: element ${c.element} >= ${m.elementCount}`;
      if (!c.capabilities.length) return `mode ${m.name}: channel ${c.name} has no capabilities`;
      for (const cap of c.capabilities) {
        if (!(cap.dmxStart <= cap.dmxEnd) || cap.dmxEnd > c.maxValue) return `mode ${m.name}: bad dmx range on ${c.name}`;
        for (const k of ["angle", "speed", "brightness", "percent", "slot"] as const) {
          const v = cap[k];
          if (v && (!Number.isFinite(v[0]) || !Number.isFinite(v[1]))) return `mode ${m.name}: non-finite ${k} on ${c.name}`;
        }
      }
    }
  }
  if (!p.physical.dims.every((d) => d > 0)) return "bad dims";
  if (!(p.physical.beamAngle[1] >= p.physical.beamAngle[0])) return "bad beam angle";
  if (p.matrix && p.matrix.positions.length !== p.matrix.pixelKeys.length) return "matrix positions mismatch";
  return null;
}

test("every bundled OFL fixture parses", { skip: !existsSync(join(libDir, "index.json")) }, () => {
  const index = JSON.parse(readFileSync(join(libDir, "index.json"), "utf8")) as LibraryEntry[];
  assert.ok(index.length > 100, "library index looks too small");
  const failures: string[] = [];
  const kinds: Record<string, number> = {};
  for (const e of index) {
    const raw = JSON.parse(readFileSync(join(libDir, e.path), "utf8"));
    let p: FixtureProfile;
    try {
      p = parseOfl(e.id, raw);
    } catch (err) {
      failures.push(`${e.id}: threw ${(err as Error).message}`);
      continue;
    }
    // the parser swallows errors into a fallback "Default" profile: treat that as a failure here
    if (p.modes.length === 1 && p.modes[0].name === "Default" && p.modes[0].channels.length === 0) {
      failures.push(`${e.id}: fell back to generic profile`);
      continue;
    }
    const err = checkProfile(p);
    if (err) failures.push(`${e.id}: ${err}`);
    if (p.modes.length !== e.modes.length) failures.push(`${e.id}: mode count differs from index`);
    else
      for (let i = 0; i < p.modes.length; i++)
        if (p.modes[i].channelCount !== e.modes[i].channels) failures.push(`${e.id}: mode ${i} footprint ${p.modes[i].channelCount} != index ${e.modes[i].channels}`);
    kinds[p.kind] = (kinds[p.kind] ?? 0) + 1;
  }
  console.log(`parsed ${index.length} fixtures; kinds:`, JSON.stringify(kinds));
  assert.deepEqual(failures, []);
});

test("all built-in profiles parse", () => {
  for (const [id, raw] of Object.entries(BUILTIN_PROFILES)) {
    const p = parseOfl(id, raw);
    assert.equal(checkProfile(p), null, id);
    assert.equal(p.manufacturer, "Neveal");
  }
});

test("parser never throws on garbage", () => {
  for (const raw of [null, 1, "x", [], {}, { modes: [{ channels: [{ insert: "matrixChannels" }] }] }, { availableChannels: { a: { capabilities: [{}] } }, modes: [{ name: "m", channels: ["a", "b", null] }] }]) {
    const p = parseOfl("x:y", raw);
    assert.ok(p.modes.length >= 1);
  }
});

test("16-bit pan/tilt, fine aliases and dmxValueResolution", () => {
  const p = parseOfl("t:pan", {
    name: "T",
    categories: ["Moving Head"],
    availableChannels: {
      Pan: { fineChannelAliases: ["Pan fine"], dmxValueResolution: "8bit", defaultValue: 128, capability: { type: "Pan", angleStart: "0deg", angleEnd: "540deg" } },
      Tilt: { fineChannelAliases: ["Tilt fine"], capability: { type: "Tilt", angleStart: "0deg", angleEnd: "270deg" } },
      Dim: { capabilities: [{ dmxRange: [0, 127], type: "Intensity" }, { dmxRange: [128, 255], type: "ShutterStrobe", shutterEffect: "Strobe", speedStart: "1Hz", speedEnd: "20Hz" }] },
    },
    modes: [
      { name: "16", channels: ["Pan", "Pan fine", "Tilt", "Tilt fine", "Dim"] },
      { name: "8", channels: ["Pan", "Tilt", "Dim"] },
    ],
  });
  const m16 = p.modes[0];
  assert.equal(m16.channels[0].maxValue, 65535);
  assert.deepEqual(m16.channels[0].fine, [1]);
  assert.equal(m16.channels[0].defaultValue, 128 * 256);
  assert.equal(m16.channels[1].offset, 2);
  assert.equal(m16.channels[2].capabilities[1].dmxStart, 128);
  const m8 = p.modes[1];
  assert.equal(m8.channels[0].maxValue, 255);
  assert.equal(m8.channels[1].capabilities[0].dmxEnd, 255);
  assert.equal(p.physical.panRange, 540);
  assert.equal(p.physical.tiltRange, 270);
  assert.equal(p.kind, "moving-head");
  assert.ok(p.movable);
});

test("matrix pixels, groups and perChannel order", () => {
  const p = parseOfl("t:bar", {
    name: "Bar",
    categories: ["Pixel Bar"],
    matrix: { pixelCount: [4, 1, 1], pixelGroups: { Master: "all", Left: ["1", "2"] } },
    availableChannels: { Dimmer: { capability: { type: "Intensity" } } },
    templateChannels: {
      "Red $pixelKey": { capability: { type: "ColorIntensity", color: "Red" } },
      "Green $pixelKey": { capability: { type: "ColorIntensity", color: "Green" } },
    },
    modes: [
      { name: "px", channels: ["Dimmer", { insert: "matrixChannels", repeatFor: "eachPixelXYZ", channelOrder: "perChannel", templateChannels: ["Red $pixelKey", "Green $pixelKey"] }] },
      { name: "grp", channels: ["Red Master", "Green Master", "Red Left"] },
    ],
  });
  assert.equal(p.kind, "pixel-bar");
  const m = p.modes[0];
  assert.equal(m.channelCount, 9);
  assert.equal(m.elementCount, 5);
  assert.equal(m.channels[1].name, "Red 1");
  assert.equal(m.channels[1].element, 1);
  assert.equal(m.channels[4].name, "Red 4");
  assert.equal(m.channels[5].name, "Green 1");
  assert.ok(p.matrix);
  assert.equal(p.matrix!.positions.length, 4);
  assert.ok(Math.abs(p.matrix!.positions[0][0] + 0.375) < 1e-9);
  const g = p.modes[1];
  assert.equal(g.channels[0].element, 0);
  assert.equal(g.channels[2].element, 1);
  assert.deepEqual(g.channels[2].elements, [1, 2]);
  assert.equal(g.elementCount, 5);
});
