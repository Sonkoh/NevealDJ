import assert from "node:assert/strict";
import { test } from "node:test";
import { KNOBS, SHOW_TYPES } from "../../src/auto/types.ts";
import { makeTrack, play, start } from "./sim.ts";

test("foresight: certainties add up to one, grow towards the drop, and the drop holds its light", () => {
  const tr = makeTrack(300, { genre: "techno" }), drop = tr.drops[0], sim = start({ type: "techno" }, 300, tr), f = sim.auto.foresight, d = sim.auto.director;
  let far = 0, near = 0, nf = 0, nn = 0, body = 0, nb = 0, before = 0, n0 = 0;
  play(sim, drop + 12, (t) => {
    const s = f.drop.reduce((a, b) => a + b, 0), b = ((drop - t) * tr.bpm) / 60, r = sim.auto.renderer!;
    if (t > 1) assert.ok(Math.abs(s - 1) < 1e-3, `${s}`);
    assert.ok(d.dropP >= 0 && d.dropP <= 1 && d.rise >= 0 && d.rise <= 1.2);
    if (b > 40 && t > 10) { far += f.soon; nf++; }
    if (b > 1 && b < 6) { near += f.soon; nn++; }
    if (b > 1 && b < 12) { before += r.light; n0++; }
    if (t > drop + 4 && t < drop + 12) { body += r.light; nb++; }
  });
  assert.ok(near / nn > far / nf + 0.2, `near ${near / nn} far ${far / nf}`);
  assert.ok(body / nb > before / n0, `drop ${body / nb} before ${before / n0}`);
});

test("kind of music: AUTO takes the show to what sounds, keeps what the user holds, and club music stays club in a break", () => {
  const tr = makeTrack(45, { genre: "dnb" }), sim = start({ type: "festival", auto: true, mine: ["speed"], strobe: 0 }, 5, tr), d = sim.auto.director, asked = { ...d.params };
  let low = 1;
  play(sim, 75, (t) => { if (t > 45) low = Math.min(low, sim.auto.foresight.club); });
  assert.ok(low > 0.35, `club ${low}`);
  assert.equal(sim.auto.report().kind, "dnb");
  assert.equal(d.params.speed, asked.speed);
  assert.equal(d.params.strobe, 0);
  const calm = start({ type: "festival", auto: true }, 5, makeTrack(1, { genre: "ambient" }));
  play(calm, 70, () => {});
  assert.ok(["lounge", "concert"].includes(calm.auto.report().kind ?? ""), `${calm.auto.report().kind} ${calm.auto.foresight.club}`);
  assert.equal(calm.auto.director.drops, 0);
  assert.ok(calm.auto.director.params.intensity < SHOW_TYPES.festival.intensity! - 0.2 && KNOBS.every((k) => calm.auto.director.params[k] >= 0 && calm.auto.director.params[k] <= 1));
});
