import assert from "node:assert/strict";
import { test } from "node:test";
import { KNOBS } from "../../src/auto/types.ts";
import { makeTrack, play, start } from "./sim.ts";

const tr = makeTrack(207, { genre: "festival" });

test("AUTO moves the controls with the music, smoothly, and respects what is taken or off", () => {
  const sim = start({ type: "festival", auto: true, mine: ["speed"], strobe: 0 }, 4, tr), d = sim.auto.director, asked = { ...d.params };
  const lo = { ...asked }, hi = { ...asked };
  let was = d.params, jump = 0, calm = 0, nc = 0, loud = 0, nl = 0;
  play(sim, 70, () => {
    const p = d.params;
    for (const k of KNOBS) { assert.ok(p[k] >= 0 && p[k] <= 1); lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); jump = Math.max(jump, Math.abs(p[k] - was[k])); }
    was = p;
    if (d.section === "drop" && d.sectionTime > 5) { loud += p.intensity; nl++; }
    if (d.section === "break" && d.sectionTime > 5) { calm += p.intensity; nc++; }
  });
  assert.ok(KNOBS.filter((k) => hi[k] - lo[k] > 0.08).length >= 10, JSON.stringify(KNOBS.map((k) => [k, (hi[k] - lo[k]).toFixed(2)])));
  assert.ok(jump < 0.06, `smooth: ${jump}`);
  assert.equal(hi.speed, lo.speed);
  assert.equal(hi.strobe, 0);
  assert.ok(loud / nl > calm / nc + 0.1, `drop ${loud / nl} break ${calm / nc}`);
  assert.ok(sim.auto.report().knobs);
  // with the scene locked nothing moves
  sim.auto.handle({ t: "auto.cmd", cmd: "lock" });
  const held = d.params;
  play(sim, 2, () => assert.equal(d.params, held), 40);
  // switched off, the controls are again the ones of the user
  sim.auto.handle({ t: "auto.params", params: { ...asked, auto: false } });
  for (const k of KNOBS) assert.equal(d.params[k], asked[k]);
  assert.equal(sim.auto.report().knobs, null);
});
