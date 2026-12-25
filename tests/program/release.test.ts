import { test } from "node:test";
import assert from "node:assert/strict";
import { useProgrammer } from "../../src/app/programmer.ts";
import { useApp } from "../../src/app/store.ts";
import type { EffectInstance } from "../../src/show/types.ts";
import { A, FAMILY_ATTRS } from "../../src/core/attributes.ts";

const fx = (id: string, fixtureIds: string[]) => ({ id, name: id, fixtureIds, layers: [], size: 1 }) as unknown as EffectInstance;
const prog = () => useProgrammer.getState();

test("releasing the selection from effects leaves them running for the others, and ends the empty ones", () => {
  prog().setEffects([fx("both", ["a", "b"]), fx("mine", ["a"]), fx("other", ["b"]), fx("draft", [])]);
  const other = prog().effects[2];
  useApp.getState().setSelection({ fixtures: ["a"], stage: [] });
  prog().releaseEffects("both");
  assert.deepEqual(prog().effects.map((e) => [e.id, e.fixtureIds.join()]), [["both", "b"], ["mine", "a"], ["other", "b"], ["draft", ""]]);
  prog().releaseEffects();
  assert.deepEqual(prog().effects.map((e) => e.id), ["both", "other", "draft"]);
  assert.equal(prog().effects[1], other);
});

test("every family can be let go of on its own, only in the selection", () => {
  const all = Object.fromEntries(Object.values(FAMILY_ATTRS).flat().map((a) => [a, 1]));
  for (const [fam, attrs] of Object.entries(FAMILY_ATTRS)) {
    useProgrammer.setState({ values: { a: { 0: { ...all } }, b: { 0: { ...all } } } });
    prog().releaseAttrs(attrs);
    const v = prog().values;
    for (const a of attrs) assert.equal(v.a[0][a], undefined, fam);
    assert.equal(Object.keys(v.a[0]).length, Object.keys(all).length - attrs.length, fam);
    assert.deepEqual(v.b[0], all);
  }
  prog().release(null);
  assert.equal(prog().values.a, undefined);
  assert.equal(prog().values.b[0][A.Pan], 1);
});
