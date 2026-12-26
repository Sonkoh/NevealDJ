import { test } from "node:test";
import assert from "node:assert/strict";
import { newer } from "../../src/app/version.ts";

test("only a later published version counts as an update", () => {
  for (const v of ["1.0.1", "1.1.0", "2.0.0", "1.0.10"]) assert.ok(newer(v, "1.0.0"), v);
  assert.ok(newer("1.10.0", "1.9.9"));
  for (const v of ["1.0.0", "0.9.9", "0.10.0", "", "2", "2.0.0-beta", "<b>9.0.0", null, undefined, 9]) assert.ok(!newer(v, "1.0.0"), String(v));
});
