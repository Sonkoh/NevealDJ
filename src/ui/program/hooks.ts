import { useMemo } from "react";
import { useApp } from "../../app/store.ts";
import { useLive } from "../../app/engineBridge.ts";
import { useSubSel } from "../../app/selection.ts";
import { currentValue, getTargets, isActive, useProgrammer } from "../../app/programmer.ts";
import { fixtureCaps, hasBit } from "./model/caps.ts";
import type { FixtureCaps } from "./model/caps.ts";
import type { LayoutFixture, PatchLayout } from "../../core/layout.ts";
import type { ProfileMode } from "../../core/profile/types.ts";

export interface ModelInfo {
  key: ProfileMode;
  name: string;
  lf: LayoutFixture;
  caps: FixtureCaps;
  ids: string[];
}

export interface SelInfo {
  ids: string[];
  fixtures: LayoutFixture[];
  mask: number;
  models: ModelInfo[];
  maxElements: number;
}

export function useLayout(): PatchLayout | null {
  return useLive((s) => s.layout);
}

export function useSelectionIds(): string[] {
  return useApp((s) => s.selection.fixtures);
}

export function selInfo(layout: PatchLayout | null, ids: string[]): SelInfo {
  const fixtures: LayoutFixture[] = [];
  const models = new Map<ProfileMode, ModelInfo>();
  let mask = 0;
  let maxElements = 1;
  if (layout) for (const id of ids) {
    const lf = layout.byId.get(id);
    if (!lf) continue;
    fixtures.push(lf);
    const caps = fixtureCaps(lf);
    mask = (mask | caps.mask) >>> 0;
    maxElements = Math.max(maxElements, lf.elementCount);
    let m = models.get(lf.mode);
    if (!m) models.set(lf.mode, (m = { key: lf.mode, name: lf.profile.shortName || lf.profile.name, lf, caps, ids: [] }));
    m.ids.push(id);
  }
  return { ids, fixtures, mask, models: [...models.values()], maxElements };
}

export function useSelInfo(): SelInfo {
  const layout = useLayout();
  const ids = useSelectionIds();
  return useMemo(() => selInfo(layout, ids), [layout, ids]);
}

export interface AttrDisplay {
  supported: boolean;
  value: number | null;
  active: boolean;
  /** values differ across targets */
  mixed: boolean;
}

/** current displayed value of an attribute for the selection (re-renders ~10 Hz with live output) */
export function useAttrDisplay(attr: number): AttrDisplay {
  const ids = useSelectionIds();
  const layout = useLayout();
  const values = useProgrammer((s) => s.values);
  const sub = useSubSel((s) => s.elements);
  const logical = useLive((s) => s.logical);
  return useMemo(() => {
    void logical; void sub; void layout;
    const tg = getTargets(attr);
    if (!tg.length) return { supported: false, value: null, active: false, mixed: false };
    const v0 = currentValue(tg[0].fixtureId, tg[0].element, attr, values);
    let mixed = false;
    for (let i = 1; i < tg.length && i < 64; i++) {
      if (Math.abs(currentValue(tg[i].fixtureId, tg[i].element, attr, values) - v0) > 1e-3) { mixed = true; break; }
    }
    return { supported: true, value: v0, active: isActive(values, ids, attr), mixed };
  }, [attr, ids, values, logical, sub, layout]);
}

export function supports(info: SelInfo, attr: number): boolean {
  return hasBit(info.mask, attr);
}

/** re-render on programmer value changes and on the ~10 Hz live snapshot; returns programmer values */
export function useProgTick(): import("../../show/types.ts").FixtureValues {
  useLive((s) => s.logical);
  return useProgrammer((s) => s.values);
}
