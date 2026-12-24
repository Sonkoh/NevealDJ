// node listen-rows.mjs <work folder>: raw.*.bin -> rows.*.bin, the inputs of the networks of src/auto/foresight.ts
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const { Foresight, RAW, CONTEXT, PLACE, STYLE, LINES } = await import("../../src/auto/foresight.ts");
const here = process.argv[2], W = 4 + CONTEXT + STYLE + LINES * PLACE;
for (const f of readdirSync(here).filter((x) => /^raw\.\d+\.bin$/.test(x))) {
  const b = readFileSync(here + "/" + f), r = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), n = r.length / RAW, out = new Float32Array(n * W), s = new Foresight();
  s.mute = true;
  for (let i = 0; i < n; i++) {
    const row = r.subarray(i * RAW, (i + 1) * RAW); s.hear(row);
    let o = i * W; out[o++] = row[0]; out[o++] = row[1]; out[o++] = s.first; out[o++] = row[3];
    out.set(s.context, o); o += CONTEXT; out.set(s.style, o); o += STYLE; out.set(s.place.subarray(0, LINES * PLACE), o);
  }
  writeFileSync(here + "/" + f.replace("raw", "rows"), Buffer.from(out.buffer));
}
