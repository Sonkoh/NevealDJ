// Generates the Neveal 3 app icon (1024x1024 PNG): a violet light beam cone on a dark rounded tile.
// Usage: node src-tauri/scripts/gen-icon.mjs [out.png]   then   npx tauri icon <out.png>
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const S = 1024;
const out = process.argv[2] ?? new URL("../app-icon.png", import.meta.url);

const VIOLET = [0x7c, 0x5c, 0xff];
const LIGHT = [0xd8, 0xcc, 0xff];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// rounded square coverage (signed distance)
function tileSdf(x, y) {
  const r = 210, h = S / 2 - 40;
  const qx = Math.abs(x - S / 2) - (h - r);
  const qy = Math.abs(y - S / 2) - (h - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

const APEX = [512, 250];
const FLOOR_Y = 800;
const HALF_W = 290; // beam half width at the floor

function shade(x, y) {
  const d = tileSdf(x, y);
  const cov = clamp(0.5 - d); // 1px AA edge
  if (cov <= 0) return [0, 0, 0, 0];
  // background: dark vertical gradient + faint vignette
  const g = y / S;
  let c = mix([0x1d, 0x18, 0x2e], [0x0b, 0x09, 0x12], g);
  const vign = Math.hypot(x - 512, y - 560) / 720;
  c = c.map((v) => v * (1 - 0.35 * vign * vign));

  // beam cone
  const t = (y - APEX[1]) / (FLOOR_Y - APEX[1]);
  if (t > 0 && t < 1.08) {
    const halfW = 34 + (HALF_W - 34) * t;
    const u = Math.abs(x - APEX[0]) / halfW; // 0 at axis, 1 at the edge
    const edge = 1 - smooth(0.82, 1.0, u);
    const core = Math.exp(-u * u * 6);
    const along = (1 - 0.55 * t) * (1 - smooth(0.98, 1.08, t));
    const k = edge * along * (0.55 + 0.45 * core);
    c = c.map((v, i) => v + mix(VIOLET, LIGHT, core * (1 - t) * 0.8)[i] * k * 0.95);
  }
  // floor pool
  const fx = (x - 512) / (HALF_W + 30), fy = (y - FLOOR_Y) / 52;
  const pool = Math.exp(-(fx * fx + fy * fy) * 2.2);
  c = c.map((v, i) => v + VIOLET[i] * pool * 0.9 + 255 * pool * pool * 0.25);

  // fixture head (dark body + glowing lens)
  const hb = Math.hypot((x - APEX[0]) / 1.35, y - (APEX[1] - 34));
  const body = clamp(68 - hb + 0.5);
  if (body > 0) c = mix(c, [0x2a, 0x24, 0x40], body);
  const lens = Math.hypot((x - APEX[0]) / 1.25, y - (APEX[1] - 6));
  const lensCov = clamp(34 - lens + 0.5);
  if (lensCov > 0) c = mix(c, mix(LIGHT, [255, 255, 255], 0.5), lensCov);
  const glow = Math.exp(-((lens / 70) ** 2));
  c = c.map((v, i) => v + LIGHT[i] * glow * 0.35);

  return [...c.map((v) => clamp(v, 0, 255)), 255 * cov];
}

// render with 2x2 supersampling
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) {
  raw[y * (S * 4 + 1)] = 0; // filter: none
  for (let x = 0; x < S; x++) {
    const acc = [0, 0, 0, 0];
    for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const p = shade(x + ox, y + oy);
      // premultiply for correct averaging at the tile edge
      acc[0] += p[0] * p[3]; acc[1] += p[1] * p[3]; acc[2] += p[2] * p[3]; acc[3] += p[3];
    }
    const o = y * (S * 4 + 1) + 1 + x * 4;
    const a = acc[3] / 4;
    raw[o] = a > 0 ? Math.round(acc[0] / acc[3]) : 0;
    raw[o + 1] = a > 0 ? Math.round(acc[1] / acc[3]) : 0;
    raw[o + 2] = a > 0 ? Math.round(acc[2] / acc[3]) : 0;
    raw[o + 3] = Math.round(a);
  }
}

// PNG encoding
const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0);
ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
writeFileSync(out, png);
console.log("icon written:", out instanceof URL ? out.pathname : out);
