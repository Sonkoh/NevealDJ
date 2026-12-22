/**
 * Stage objects -> static instances in the shared batches (+ pick boxes).
 * Conventions (shared with src/app/stageCatalog.ts):
 *  - origin = bottom centre for everything standing (deck, tower, screen, wall, box, ...)
 *  - floor: top surface at origin y
 *  - truss: origin = centre of its axis, length along local X, square section 0.29 (box30/tri30) / 0.39 (box40)
 *  - screen: emissive face towards local +Z, bottom edge at origin
 *  - stairs ascend towards local -Z; persons / crowd face local -Z (towards the stage)
 */
import type { StageObject } from "../show/types.ts";
import type { World } from "./world.ts";
import { hash01, hashString, hexToLinear, m34Compose, m34TRzS, m34TRyS } from "./math.ts";

const col = new Float32Array(3);

function num(p: Record<string, unknown>, k: string, d: number): number {
  const v = p[k];
  return typeof v === "number" && Number.isFinite(v) ? v : d;
}

export function trussSection(section: unknown): number {
  return section === "box40" ? 0.39 : 0.29;
}

export interface ScreenInfo {
  owner: number;
  id: string;
  w: number;
  h: number;
  pitch: number;
}

/** Build one stage object. Returns screen info when it is an LED screen (front panel drawn separately). */
export function buildStageObject(world: World, o: StageObject, owner: number): ScreenInfo | null {
  const p = o.params;
  const C = (fr: number, fg: number, fb: number): Float32Array => {
    hexToLinear(o.color, col, 0, fr, fg, fb);
    return col;
  };
  switch (o.type) {
    case "area":
      return null; // only lines, drawn by the Visualizer overlay
    case "floor": {
      const w = num(p, "w", 20), d = num(p, "d", 20);
      const c = C(0.012, 0.013, 0.016);
      world.part("box", owner, 0, -0.03, 0, w, 0.06, d, c[0], c[1], c[2], 0.35, 0, 0, 0, 1);
      world.setBox(owner, -w / 2, -0.06, -d / 2, w / 2, 0, d / 2);
      return null;
    }
    case "deck": {
      const w = num(p, "w", 2), d = num(p, "d", 1), h = num(p, "h", 1);
      const c = C(0.02, 0.022, 0.028);
      world.part("box", owner, 0, h - 0.03, 0, w, 0.06, d, c[0], c[1], c[2], 0.3);
      if (p.skirt === false) {
        const lx = w / 2 - 0.06, lz = d / 2 - 0.06;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) world.part("cylLow", owner, sx * lx, (h - 0.06) / 2, sz * lz, 0.06, h - 0.06, 0.06, 0.4, 0.4, 0.42, 0.6);
      } else {
        world.part("box", owner, 0, (h - 0.06) / 2, 0, w - 0.03, h - 0.06, d - 0.03, 0.006, 0.006, 0.007, 0.02);
      }
      world.setBox(owner, -w / 2, 0, -d / 2, w / 2, h, d / 2);
      return null;
    }
    case "truss": {
      const L = Math.max(0.1, num(p, "length", 3));
      const s = trussSection(p.section);
      const tri = p.section === "tri30";
      const n = Math.max(1, Math.round(L / 0.5));
      const ml = L / n;
      const c = C(0.55, 0.56, 0.6);
      for (let i = 0; i < n; i++) world.part(tri ? "trussTri" : "trussBox", owner, -L / 2 + (i + 0.5) * ml, 0, 0, ml, s, s, c[0], c[1], c[2], 0.9);
      // end plates / couplers
      world.part("box", owner, -L / 2 + 0.01, 0, 0, 0.02, s * 0.9, s * 0.9, c[0] * 0.7, c[1] * 0.7, c[2] * 0.7, 0.8);
      world.part("box", owner, L / 2 - 0.01, 0, 0, 0.02, s * 0.9, s * 0.9, c[0] * 0.7, c[1] * 0.7, c[2] * 0.7, 0.8);
      world.setBox(owner, -L / 2, -s / 2, -s / 2, L / 2, s / 2, s / 2);
      world.owners[owner].hangable = true;
      return null;
    }
    case "truss-tower": {
      const H = Math.max(0.5, num(p, "height", 6));
      const s = trussSection(p.section);
      const n = Math.max(1, Math.round(H / 0.5));
      const ml = H / n;
      const c = C(0.55, 0.56, 0.6);
      for (let i = 0; i < n; i++) {
        m34TRzS(world.tl, 0, 0, (i + 0.5) * ml, 0, Math.PI / 2, ml, s, s);
        world.partM("trussBox", owner, c[0], c[1], c[2], 0.9);
      }
      world.part("box", owner, 0, 0.01, 0, 1.0, 0.02, 1.0, 0.05, 0.05, 0.055, 0.5);
      world.part("box", owner, 0, H - 0.12, 0, s + 0.08, 0.24, s + 0.08, 0.06, 0.06, 0.065, 0.6);
      world.setBox(owner, -s / 2, 0, -s / 2, s / 2, H, s / 2);
      return null;
    }
    case "screen": {
      const w = num(p, "w", 4), h = num(p, "h", 2.25);
      const c = C(0.008, 0.009, 0.012);
      world.part("box", owner, 0, h / 2, -0.06, w + 0.04, h + 0.04, 0.12, c[0], c[1], c[2], 0.3);
      world.setBox(owner, -w / 2, 0, -0.12, w / 2, h, 0.01);
      return { owner, id: o.id, w, h, pitch: num(p, "pixelPitch", 3.9) };
    }
    case "wall": {
      const w = num(p, "w", 6), h = num(p, "h", 4), d = num(p, "d", 0.2);
      const c = C(0.017, 0.019, 0.025);
      world.part("box", owner, 0, h / 2, 0, w, h, d, c[0], c[1], c[2], 0.1);
      world.setBox(owner, -w / 2, 0, -d / 2, w / 2, h, d / 2);
      return null;
    }
    case "box": {
      const w = num(p, "w", 1), h = num(p, "h", 1), d = num(p, "d", 1);
      const c = C(0.04, 0.045, 0.06);
      world.part("box", owner, 0, h / 2, 0, w, h, d, c[0], c[1], c[2], 0.25);
      world.setBox(owner, -w / 2, 0, -d / 2, w / 2, h, d / 2);
      return null;
    }
    case "cylinder": {
      const r = num(p, "r", 0.5), h = num(p, "h", 1);
      const c = C(0.04, 0.045, 0.06);
      world.part("cyl", owner, 0, h / 2, 0, r * 2, h, r * 2, c[0], c[1], c[2], 0.25);
      world.setBox(owner, -r, 0, -r, r, h, r);
      return null;
    }
    case "stairs": {
      const w = num(p, "w", 1.2), d = num(p, "d", 1.6), h = num(p, "h", 1);
      const n = Math.max(1, Math.round(num(p, "steps", 5)));
      const sd = d / n;
      const c = C(0.02, 0.022, 0.028);
      for (let i = 0; i < n; i++) {
        const top = ((i + 1) * h) / n;
        world.part("box", owner, 0, top / 2, d / 2 - (i + 0.5) * sd, w, top, sd, c[0], c[1], c[2], 0.25);
      }
      world.setBox(owner, -w / 2, 0, -d / 2, w / 2, h, d / 2);
      return null;
    }
    case "person": {
      const h = num(p, "h", 1.75);
      const c = C(0.05, 0.055, 0.065);
      m34TRyS(world.tl, 0, 0, 0, 0, Math.PI, h, h, h);
      world.partM("person", owner, c[0], c[1], c[2], 0.15);
      world.setBox(owner, -0.25, 0, -0.15, 0.25, h, 0.15);
      return null;
    }
    case "crowd": {
      const w = num(p, "w", 12), d = num(p, "d", 8);
      const dens = Math.max(0.05, Math.min(6, num(p, "density", 1.5)));
      const sp = 1 / Math.sqrt(dens);
      const nx = Math.max(1, Math.floor(w / sp)), nz = Math.max(1, Math.floor(d / sp));
      const seed = hashString(o.id);
      const c = C(0.035, 0.038, 0.045);
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          const k = seed + j * 7919 + i * 104729;
          const x = -w / 2 + (i + 0.5) * (w / nx) + (hash01(k) - 0.5) * sp * 0.6;
          const z = -d / 2 + (j + 0.5) * (d / nz) + (hash01(k + 1) - 0.5) * sp * 0.6;
          const hh = 1.58 + hash01(k + 2) * 0.32;
          const yaw = Math.PI + (hash01(k + 3) - 0.5) * 0.9;
          const t = 0.6 + hash01(k + 4) * 0.8;
          const hw = hh * (0.9 + hash01(k + 5) * 0.2);
          m34TRyS(world.tl, 0, x, 0, z, yaw, hw, hh, hw);
          world.partM("person", owner, c[0] * t, c[1] * t, c[2] * t * 1.1, 0.12);
        }
      }
      world.setBox(owner, -w / 2, 0, -d / 2, w / 2, 1.9, d / 2);
      return null;
    }
    case "dj-booth": {
      const w = num(p, "w", 2.4), d = num(p, "d", 0.9), h = num(p, "h", 1.05);
      const c = C(0.01, 0.011, 0.014);
      world.part("box", owner, 0, h - 0.025, 0, w, 0.05, d, c[0], c[1], c[2], 0.5);
      world.part("box", owner, 0, (h - 0.05) / 2, d / 2 - 0.03, w, h - 0.05, 0.06, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, 0.3);
      world.part("box", owner, -w / 2 + 0.03, (h - 0.05) / 2, 0, 0.06, h - 0.05, d, c[0], c[1], c[2], 0.3);
      world.part("box", owner, w / 2 - 0.03, (h - 0.05) / 2, 0, 0.06, h - 0.05, d, c[0], c[1], c[2], 0.3);
      // decks + mixer with faint screen glow
      const dw = Math.min(0.32, w / 5);
      for (const x of [-dw * 1.6, 0, dw * 1.6]) {
        world.part("box", owner, x, h + 0.04, -0.05, x === 0 ? dw * 0.8 : dw, 0.08, 0.4, 0.02, 0.02, 0.022, 0.6);
        if (x !== 0) world.part("disc", owner, x, h + 0.081, -0.02, dw * 0.8, 1, dw * 0.8, 0.03, 0.03, 0.03, 0.8, 0.02, 0.03, 0.05);
      }
      world.part("box", owner, 0, h + 0.13, -0.18, dw * 0.7, 0.1, 0.02, 0.01, 0.01, 0.01, 0.6, 0.12, 0.18, 0.3);
      world.setBox(owner, -w / 2, 0, -d / 2, w / 2, h + 0.1, d / 2);
      return null;
    }
    case "speaker": {
      const w = num(p, "w", 0.8), h = num(p, "h", 4), d = num(p, "d", 0.7);
      const c = C(0.008, 0.008, 0.009);
      const n = Math.max(1, Math.round(h / Math.max(0.4, w * 0.7)));
      const ch = h / n;
      for (let i = 0; i < n; i++) {
        const y = (i + 0.5) * ch;
        world.part("box", owner, 0, y, 0, w, ch * 0.97, d, c[0], c[1], c[2], 0.2);
        // grille + driver
        world.part("box", owner, 0, y, d / 2 + 0.002, w * 0.92, ch * 0.88, 0.004, 0.022, 0.022, 0.024, 0.05);
        m34Compose(world.tl, 0, 0, y, d / 2 + 0.006, 90, 0, 0, Math.min(w, ch) * 0.62, 1, Math.min(w, ch) * 0.62);
        world.partM("disc", owner, 0.012, 0.012, 0.013, 0.3);
      }
      world.setBox(owner, -w / 2, 0, -d / 2, w / 2, h, d / 2);
      return null;
    }
    default: {
      world.part("box", owner, 0, 0.5, 0, 1, 1, 1, 0.05, 0.05, 0.05, 0.2);
      world.setBox(owner, -0.5, 0, -0.5, 0.5, 1, 0.5);
      return null;
    }
  }
}
