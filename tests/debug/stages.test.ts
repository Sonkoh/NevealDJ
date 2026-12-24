import assert from "node:assert/strict";
import { test } from "node:test";
import { findPatchIssues } from "../../src/app/patchUtils.ts";
import { getProfiles } from "../../src/app/profiles.ts";
import { SIZES, makeStage } from "../../src/debug/stages.ts";

test("stages for testing: every size works, grows, repeats with the same number and never sends DMX", () => {
  let last = 0;
  for (const size of SIZES) {
    let sum = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = makeStage(seed, size), f = s.show.fixtures, issues = findPatchIssues(f, getProfiles(s.show.profiles)), msg = `${size} ${seed}`;
      assert.equal(issues.overlap.size + issues.overflow.size, 0, msg);
      assert.deepEqual(s.show.settings.dmx.outputs, [], msg);
      assert.ok(s.show.stage.some((o) => o.type === "crowd") && s.show.stage.some((o) => o.type === "dj-booth"), msg);
      const again = makeStage(seed, size);
      assert.deepEqual(again.show.fixtures.map((x) => x.transform), f.map((x) => x.transform), msg);
      sum += s.lights;
    }
    assert.ok(sum > last * 1.3, `${size} ${sum} ${last}`);
    last = sum;
  }
});
