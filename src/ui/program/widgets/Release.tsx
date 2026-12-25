import { A } from "../../../core/attributes.ts";
import { isActive, useProgrammer } from "../../../app/programmer.ts";
import { useT } from "../../../i18n/index.ts";
import { useSelectionIds } from "../hooks.ts";

/** × next to a control: gives those attributes back to the show. Off while nothing is held. */
export function ReleaseX({ attrs, ids }: { attrs: number[]; ids?: string[] }) {
  const t = useT();
  const sel = useSelectionIds();
  const values = useProgrammer((s) => s.values);
  const on = ids ?? sel;
  const held = attrs.some((a) => isActive(values, on, a));
  return (
    <button className="nv-prog-attr-rel" disabled={!held} onClick={() => useProgrammer.getState().releaseAttrs(attrs, ids && { fixtureIds: ids })} title={t("prog.attr.release")} aria-label={t("prog.attr.release")}>
      ×
    </button>
  );
}

/** × of the RGB mix. Mixing a colour also puts the wheel on Auto: that goes away with it, a chosen slot stays. */
export function ReleaseRgb() {
  const t = useT();
  const ids = useSelectionIds();
  const values = useProgrammer((s) => s.values);
  const rgb = [A.ColorR, A.ColorG, A.ColorB];
  const held = rgb.some((a) => isActive(values, ids, a));
  const release = () => {
    const prog = useProgrammer.getState();
    prog.releaseAttrs(rgb);
    const auto = ids.filter((id) => isActive(values, [id], A.ColorWheel) && Object.values(values[id]).every((el) => !el[A.ColorWheel]));
    if (auto.length) prog.releaseAttrs([A.ColorWheel], { fixtureIds: auto });
  };
  return <button className="nv-prog-attr-rel" disabled={!held} onClick={release} title={t("prog.attr.release")} aria-label={t("prog.attr.release")}>×</button>;
}

/** same bar on top of every tab: what the selection holds here, let go of this tab, let go of everything */
export function ReleaseBar({ attrs, name, fx }: { attrs: number[]; name: string; fx?: boolean }) {
  const t = useT();
  const ids = useSelectionIds();
  const values = useProgrammer((s) => s.values);
  const effects = useProgrammer((s) => s.effects);
  const running = effects.some((e) => e.fixtureIds.some((id) => ids.includes(id)));
  const held = fx ? running : attrs.some((a) => isActive(values, ids, a));
  const any = running || ids.some((id) => !!values[id]);
  const prog = useProgrammer.getState();
  return (
    <div className="nv-prog-release">
      <span className={"nv-prog-release-state" + (held ? " on" : "")}>{t(held ? "prog.rel.held" : "prog.rel.free")}</span>
      <button className="nv-prog-btn sm" disabled={!held} onClick={() => (fx ? prog.releaseEffects() : prog.releaseAttrs(attrs))} title={t(fx ? "prog.rel.fxHint" : "prog.rel.tabHint")}>
        {t("prog.rel.tab", { name })}
      </button>
      <button className="nv-prog-btn sm" disabled={!any} onClick={() => { prog.release(null); prog.releaseEffects(); }} title={t("prog.rel.allHint")}>{t("prog.rel.all")}</button>
    </div>
  );
}
