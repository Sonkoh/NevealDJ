import { useRef, useState } from "react";
import { A, FAMILY_ATTRS } from "../../../core/attributes.ts";
import { currentValue, getTargets, isActive, useProgrammer } from "../../../app/programmer.ts";
import { useT } from "../../../i18n/index.ts";
import { useProgTick } from "../hooks.ts";
import type { SelInfo } from "../hooks.ts";
import { hasBit } from "../model/caps.ts";
import { GELS, hexToRgb, hsvToRgb, kelvinToRgb, linearToSrgbRgb, rgbToHex, rgbToHsv, srgbToLinearRgb } from "../model/color.ts";
import type { RGB } from "../model/color.ts";
import { ColorWheel } from "../widgets/ColorWheel.tsx";
import { AttrRow } from "../widgets/AttrRow.tsx";
import { NumField } from "../widgets/NumField.tsx";
import { Fader } from "../widgets/Fader.tsx";
import { PresetPool } from "../PresetPools.tsx";

export function ColorTab({ info }: { info: SelInfo }) {
  const t = useT();
  const values = useProgTick();
  const prog = useProgrammer.getState();
  const last = useRef<{ h: number; s: number }>({ h: 0, s: 0 });
  const [hexEdit, setHexEdit] = useState<string | null>(null);

  // current colour (sRGB) of the first colour target + dots for the others
  const tg = getTargets(A.ColorR);
  let srgb: RGB = [1, 1, 1];
  const dots: { h: number; s: number }[] = [];
  if (tg.length) {
    const lin = (i: number): RGB => [
      currentValue(tg[i].fixtureId, tg[i].element, A.ColorR, values),
      currentValue(tg[i].fixtureId, tg[i].element, A.ColorG, values),
      currentValue(tg[i].fixtureId, tg[i].element, A.ColorB, values),
    ];
    srgb = linearToSrgbRgb(lin(0));
    const stride = Math.max(1, Math.floor(tg.length / 48));
    for (let i = stride; i < tg.length; i += stride) {
      const [h, s] = rgbToHsv(...linearToSrgbRgb(lin(i)));
      dots.push({ h, s });
    }
  }
  let [h, s, v] = rgbToHsv(srgb[0], srgb[1], srgb[2]);
  if (v > 0.01 && s > 0.01) last.current = { h, s };
  else if (v <= 0.01) { h = last.current.h; s = last.current.s; }
  else h = last.current.h;

  const apply = (hh: number, ss: number, vv: number) => {
    last.current = { h: hh, s: ss };
    prog.setColor(srgbToLinearRgb(hsvToRgb(hh, ss, vv)));
  };
  const applySrgb = (c: RGB) => prog.setColor(srgbToLinearRgb(c));
  const hex = rgbToHex(srgb[0], srgb[1], srgb[2]);
  const hasRgb = hasBit(info.mask, A.ColorR);
  const ctcRange = info.models.reduce<[number, number] | null>((r, m) => (m.caps.ctc ? (r ? [Math.min(r[0], m.caps.ctc[0]), Math.max(r[1], m.caps.ctc[1])] : m.caps.ctc) : r), null);

  const held = FAMILY_ATTRS.color.some((a) => isActive(values, info.ids, a));

  const rainbow = () => {
    const n = (c: { t: number; count: number }) => (c.count > 1 ? (c.t * 360 * (c.count - 1)) / c.count : h);
    prog.setAttrs([
      [A.ColorR, (c) => srgbToLinearRgb(hsvToRgb(n(c), 1, 1))[0]],
      [A.ColorG, (c) => srgbToLinearRgb(hsvToRgb(n(c), 1, 1))[1]],
      [A.ColorB, (c) => srgbToLinearRgb(hsvToRgb(n(c), 1, 1))[2]],
      [A.ColorWheel, 0],
    ]);
  };

  return (
    <div className="nv-prog-color">
      <div className="nv-prog-color-head">
        <span className={"nv-prog-color-state" + (held ? " on" : "")}>{t(held ? "prog.color.held" : "prog.color.free")}</span>
        <button className="nv-prog-btn sm" disabled={!held} onClick={() => prog.release(["color"])} title={t("prog.color.releaseHint")}>{t("prog.attr.release")}</button>
      </div>
      {hasRgb && (
        <div className="nv-prog-color-top">
          <ColorWheel h={h} s={s} v={v} dots={dots} size={176} onChange={(hh, ss) => apply(hh, ss, v > 0.02 ? v : 1)} />
          <div className="nv-prog-color-side">
            <div className="nv-prog-color-preview" style={{ background: hex }} />
            <label className="nv-prog-mini-label">{t("prog.color.saturation")}</label>
            <Fader value={s} onChange={(x) => apply(h, x, v > 0.02 ? v : 1)} style={{ background: `linear-gradient(90deg, #fff, ${rgbToHex(...hsvToRgb(h, 1, 1))})` }} className="grad" />
            <label className="nv-prog-mini-label">{t("prog.color.brightness")}</label>
            <Fader value={v} onChange={(x) => apply(h, s, x)} style={{ background: `linear-gradient(90deg, #000, ${rgbToHex(...hsvToRgb(h, s, 1))})` }} className="grad" />
            <div className="nv-prog-color-fields">
              <input
                className="nv-prog-input mono"
                value={hexEdit ?? hex}
                onChange={(e) => setHexEdit(e.target.value)}
                onFocus={(e) => { setHexEdit(hex); e.target.select(); }}
                onBlur={() => { const c = hexEdit && hexToRgb(hexEdit); if (c) applySrgb(c); setHexEdit(null); }}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); e.stopPropagation(); }}
              />
            </div>
            <div className="nv-prog-color-rgb">
              {(["R", "G", "B"] as const).map((k, i) => (
                <label key={k}>
                  <span>{k}</span>
                  <NumField value={Math.round(srgb[i] * 255)} min={0} max={255} decimals={0} step={1} width={40}
                    onChange={(x) => { const c: RGB = [srgb[0], srgb[1], srgb[2]]; c[i] = x / 255; applySrgb(c); }} />
                </label>
              ))}
            </div>
          </div>
        </div>
      )}
      {hasRgb && (
        <>
          <div className="nv-prog-section-title">{t("prog.color.gels")}</div>
          <div className="nv-prog-swatches">
            {GELS.map((g) => (
              <button key={g.key} className="nv-prog-swatch" style={{ background: g.hex }} title={t("prog.gel." + g.key)} onClick={() => applySrgb(hexToRgb(g.hex)!)} />
            ))}
            <button className="nv-prog-btn sm" onClick={rainbow} title={t("prog.color.rainbowHint")}>{t("prog.color.rainbow")}</button>
          </div>
        </>
      )}
      {info.models.filter((m) => m.caps.colorWheel.length > 0).map((m) => {
        const cur = Math.round(currentValue(m.ids[0], 0, A.ColorWheel, values));
        return (
          <div key={m.name + m.ids[0]} className="nv-prog-wheelrow">
            <div className="nv-prog-section-title">{t("prog.color.wheel", { model: m.name })}</div>
            <div className="nv-prog-swatches">
              <button className={"nv-prog-wslot auto" + (cur === 0 ? " on" : "")} onClick={() => prog.setAttr(A.ColorWheel, 0, { fixtureIds: m.ids })} title={t("prog.color.wheelAuto")}>
                {t("prog.color.auto")}
              </button>
              {m.caps.colorWheel.map((sl) => {
                const bg = sl.colors.length > 1
                  ? `linear-gradient(90deg, ${sl.colors.join(", ")})`
                  : sl.colors[0] ?? (sl.ct ? rgbToHex(...kelvinToRgb(sl.ct)) : "#888");
                return (
                  <button key={sl.k} className={"nv-prog-wslot" + (cur === sl.k ? " on" : "")} style={{ background: bg }} title={sl.name}
                    onClick={() => prog.setAttr(A.ColorWheel, sl.k, { fixtureIds: m.ids })}>
                    <span>{sl.k}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      <AttrRow attr={A.CTC} min={ctcRange ? ctcRange[0] : 2700} max={ctcRange ? ctcRange[1] : 8000}>
        <button className="nv-prog-btn xs" onClick={() => prog.setAttr(A.CTC, 3200)}>3200</button>
        <button className="nv-prog-btn xs" onClick={() => prog.setAttr(A.CTC, 5600)}>5600</button>
      </AttrRow>
      <AttrRow attr={A.UV} />
      <AttrRow attr={A.ColorSpin} />
      <div className="nv-prog-section-title">{t("prog.pool.color")}</div>
      <PresetPool family="color" compact />
    </div>
  );
}
