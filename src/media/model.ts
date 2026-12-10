/**
 * Media module data model helpers.
 *
 * Persisted media configuration that the base contract (src/show/types.ts) does not model yet is stored
 * as OPTIONAL extra fields on the existing JSON objects (they survive save/load untouched):
 *   - MediaBankEx.layers / fx / fxAmount / crossfade  -> per-bank (= per-screen) layer stack and screen FX
 *   - ScreenOutputEx.rects                             -> screen -> normalized rect inside the output
 * (proposed for folding into the contract; see media module report).
 *
 * Screen <-> control fixture matching rule (documented, used everywhere):
 *   fixtures whose profileId is "neveal:led-screen" (or whose parsed profile kind is "screen") are screen
 *   control fixtures. A fixture controls screen S when `fixture.parentId === S.id`; otherwise when its
 *   name equals S's name (trimmed, case-insensitive). Every screen gets at most one control fixture
 *   (first match in patch order wins); a fixture controls at most one screen.
 */
import type { Fixture, MediaBank, MediaItem, ScreenOutput, Show, StageObject } from "../show/types.ts";

export const SCREEN_PROFILE_ID = "neveal:led-screen";

export type BlendMode = "normal" | "add" | "multiply" | "screen";
export type FitMode = "cover" | "contain" | "stretch";

export interface MediaLayerCfg {
  id: string;
  /** "clip" = driven by the bank clip selected through A.MediaClip, otherwise a fixed media item id */
  source: string;
  blend: BlendMode;
  opacity: number; // 0..1
  fx: string; // FX id ("none" = off)
  fxAmount: number; // 0..1
  fit: FitMode;
  enabled: boolean;
}

export interface MediaBankEx extends MediaBank {
  /** layer stack bottom -> top (default: one clip layer) */
  layers?: MediaLayerCfg[];
  /** screen FX applied on the composed screen; amount = max(fxAmount, fixture MediaFx) */
  fx?: string;
  fxAmount?: number;
  /** clip crossfade seconds (default 0.5) */
  crossfade?: number;
}

/** [x, y, w, h] normalized 0..1, origin top-left of the output */
export type OutRect = [number, number, number, number];

export interface ScreenOutputEx extends ScreenOutput {
  rects?: Record<string, OutRect>;
}

export const MAX_LAYERS = 4;
export const DEFAULT_XFADE = 0.5;
/** max width/height of the per-screen canvas given to the 3D visualizer */
export const PREVIEW_MAX = 1280;
export const OUTPUT_MAX = 4096;

export function newId(): string {
  return crypto.randomUUID();
}

export function defaultLayers(): MediaLayerCfg[] {
  return [{ id: "base", source: "clip", blend: "normal", opacity: 1, fx: "none", fxAmount: 0, fit: "cover", enabled: true }];
}

export function bankLayers(bank: MediaBankEx | null | undefined): MediaLayerCfg[] {
  const l = bank?.layers;
  return l && l.length ? l : defaultLayers();
}

export function getScreens(show: Show): StageObject[] {
  const out: StageObject[] = [];
  for (const o of show.stage) if (o.type === "screen") out.push(o);
  return out;
}

function num(v: unknown, def: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : def;
}

/** physical size in metres and native pixel resolution of a screen object */
export function screenInfo(o: StageObject): { w: number; h: number; pitch: number; resX: number; resY: number } {
  const p = o.params;
  const w = num(p.w ?? p.width, 4);
  const h = num(p.h ?? p.height, 2.25);
  const pitch = num(p.pixelPitch ?? p.pitch, 3.9); // mm
  let resX = Math.round((w * 1000) / pitch);
  let resY = Math.round((h * 1000) / pitch);
  if (typeof p.resX === "number" && p.resX > 0) resX = Math.round(p.resX);
  if (typeof p.resY === "number" && p.resY > 0) resY = Math.round(p.resY);
  return { w, h, pitch, resX: Math.max(1, resX), resY: Math.max(1, resY) };
}

/** resolution capped to `max` on the longest side (keeps aspect) */
export function cappedRes(resX: number, resY: number, max: number): [number, number] {
  const s = Math.min(1, max / Math.max(resX, resY));
  return [Math.max(1, Math.round(resX * s)), Math.max(1, Math.round(resY * s))];
}

export function isScreenFixture(f: Fixture): boolean {
  return f.profileId === SCREEN_PROFILE_ID;
}

/** screen id -> control fixture (see rule in file header) */
export function matchScreenFixtures(show: Show): Map<string, Fixture> {
  const res = new Map<string, Fixture>();
  const screens = getScreens(show);
  const used = new Set<string>();
  const cands = show.fixtures.filter(isScreenFixture);
  for (const s of screens) {
    const f = cands.find((c) => !used.has(c.id) && c.parentId === s.id);
    if (f) {
      res.set(s.id, f);
      used.add(f.id);
    }
  }
  for (const s of screens) {
    if (res.has(s.id)) continue;
    const name = s.name.trim().toLowerCase();
    const f = cands.find((c) => !used.has(c.id) && !c.parentId && c.name.trim().toLowerCase() === name);
    if (f) {
      res.set(s.id, f);
      used.add(f.id);
    }
  }
  return res;
}

export function bankForScreen(show: Show, screenId: string): MediaBankEx | null {
  const id = show.screenBanks[screenId];
  if (!id) return null;
  return (show.mediaBanks.find((b) => b.id === id) as MediaBankEx | undefined) ?? null;
}

export function mediaById(show: Show, id: string | null | undefined): MediaItem | null {
  if (!id) return null;
  return show.media.find((m) => m.id === id) ?? null;
}

// ------------------------------------------------------------------ immutable update helpers

/** returns show with a bank assigned to the screen (creates one named after the screen) */
export function ensureBank(show: Show, screenId: string): { show: Show; bank: MediaBankEx } {
  const b = bankForScreen(show, screenId);
  if (b) return { show, bank: b };
  const scr = show.stage.find((o) => o.id === screenId);
  const bank: MediaBankEx = { id: newId(), name: scr?.name ?? "Bank", clips: [], layers: defaultLayers(), fx: "none", fxAmount: 0, crossfade: DEFAULT_XFADE };
  return {
    show: { ...show, mediaBanks: [...show.mediaBanks, bank], screenBanks: { ...show.screenBanks, [screenId]: bank.id } },
    bank,
  };
}

export function updateBank(show: Show, screenId: string, fn: (b: MediaBankEx) => MediaBankEx): Show {
  const r = ensureBank(show, screenId);
  const nb = fn(r.bank);
  if (nb === r.bank) return r.show;
  return { ...r.show, mediaBanks: r.show.mediaBanks.map((b) => (b.id === nb.id ? nb : b)) };
}

export function setBankClip(show: Show, screenId: string, slot: number /* 1-based */, mediaId: string | null): Show {
  return updateBank(show, screenId, (b) => {
    const clips = b.clips.slice();
    while (clips.length < slot) clips.push("");
    clips[slot - 1] = mediaId ?? "";
    while (clips.length && !clips[clips.length - 1]) clips.pop();
    return { ...b, clips };
  });
}

export function updateLayer(show: Show, screenId: string, layerId: string, patch: Partial<MediaLayerCfg>): Show {
  return updateBank(show, screenId, (b) => ({ ...b, layers: bankLayers(b).map((l) => (l.id === layerId ? { ...l, ...patch } : l)) }));
}

export function updateMedia(show: Show, id: string, fn: (m: MediaItem) => MediaItem): Show {
  return { ...show, media: show.media.map((m) => (m.id === id ? fn(m) : m)) };
}

export function removeMedia(show: Show, id: string): Show {
  return {
    ...show,
    media: show.media.filter((m) => m.id !== id),
    mediaBanks: show.mediaBanks.map((b) => {
      const bx = b as MediaBankEx;
      const clips = b.clips.map((c) => (c === id ? "" : c));
      const layers = bx.layers?.map((l) => (l.source === id ? { ...l, source: "clip" } : l));
      return { ...bx, clips, ...(layers ? { layers } : {}) };
    }),
    pixelMaps: show.pixelMaps.map((p) => (p.source.kind === "media" && p.source.mediaId === id ? { ...p, enabled: false } : p)),
  };
}

export function updateOutput(show: Show, id: string, fn: (o: ScreenOutputEx) => ScreenOutputEx): Show {
  return { ...show, outputs: show.outputs.map((o) => (o.id === id ? fn(o as ScreenOutputEx) : o)) };
}

/** default rects: screens side by side, keeping each screen's aspect, fitted to the output */
export function defaultRects(show: Show, out: ScreenOutput): Record<string, OutRect> {
  const res: Record<string, OutRect> = {};
  const n = out.screenIds.length;
  if (!n) return res;
  let x = 0;
  for (const id of out.screenIds) {
    const s = show.stage.find((o) => o.id === id);
    const info = s ? screenInfo(s) : null;
    const w = 1 / n;
    let h = 1;
    if (info) {
      const pxW = w * out.width;
      h = Math.min(1, pxW / (info.resX / info.resY) / out.height);
    }
    res[id] = [x, 0, w, h];
    x += w;
  }
  return res;
}

export function outputRect(show: Show, out: ScreenOutputEx, screenId: string): OutRect {
  const r = out.rects?.[screenId];
  if (r) return r;
  return defaultRects(show, out)[screenId] ?? [0, 0, 1, 1];
}

export function outputLabel(outputId: string): string {
  return "output-" + outputId.replace(/[^a-zA-Z0-9_-]/g, "");
}
