import { useState } from "react";
import { useApp } from "../../app/store.ts";
import { useProgrammer } from "../../app/programmer.ts";
import { deletePreset, presetAttrs, recordPreset, setPresetProps, updatePreset } from "../../app/cues.ts";
import type { Preset, PresetFamily } from "../../show/types.ts";
import { useT } from "../../i18n/index.ts";
import { Menu, TextPrompt, anchorOf } from "./widgets/Popover.tsx";
import type { Anchor } from "./widgets/Popover.tsx";
import { A } from "../../core/attributes.ts";

const FAM_VAR: Record<PresetFamily, string> = {
  intensity: "var(--fam-intensity)", color: "var(--fam-color)", position: "var(--fam-position)", beam: "var(--fam-beam)",
  gobo: "var(--fam-gobo)", fx: "var(--fam-fx)", all: "var(--accent-2)",
};

function presetIcon(p: Preset): string {
  switch (p.family) {
    case "position": return "⌖";
    case "beam": return "◭";
    case "gobo": return "✺";
    case "intensity": {
      const v = p.universal?.[A.Dimmer];
      return v !== undefined ? Math.round(v * 100) + "%" : "◐";
    }
    case "fx": return "∿";
    default: return "★";
  }
}

/** one pool of presets of a family: click = apply to selection, + = record from programmer */
export function PresetPool({ family, compact }: { family: PresetFamily; compact?: boolean }) {
  const t = useT();
  const presets = useApp((s) => s.show.presets);
  const selection = useApp((s) => s.selection.fixtures);
  const progValues = useProgrammer((s) => s.values);
  const [menu, setMenu] = useState<{ id: string; anchor: Anchor } | null>(null);
  const [rename, setRename] = useState<{ id: string; anchor: Anchor } | null>(null);
  const list = presets.filter((p) => p.family === family);
  const canRecord = Object.keys(progValues).length > 0;

  const record = (el: Element, mode?: "universal" | "perFixture") => {
    const id = recordPreset(family, { mode });
    if (id) setRename({ id, anchor: anchorOf(el) });
  };

  return (
    <div className={"nv-prog-pool" + (compact ? " compact" : "")} style={{ ["--pool-color" as string]: FAM_VAR[family] }}>
      <div className="nv-prog-pool-grid">
        {list.map((p) => (
          <button
            key={p.id}
            className={"nv-prog-pool-tile preset fam-" + p.family}
            onClick={() => useProgrammer.getState().applyPreset(p)}
            onContextMenu={(e) => { e.preventDefault(); setMenu({ id: p.id, anchor: { x: e.clientX, y: e.clientY } }); }}
            onDoubleClick={(e) => setRename({ id: p.id, anchor: anchorOf(e.currentTarget) })}
            disabled={!selection.length}
            title={`${p.name} · ${p.universal ? t("prog.preset.universal") : t("prog.preset.perFixture")}`}
            draggable
            onDragStart={(e) => e.dataTransfer.setData("application/x-neveal", JSON.stringify({ kind: "preset", id: p.id }))}
          >
            {p.swatch ? <span className="nv-prog-pool-swatch" style={{ background: p.swatch }} /> : <span className="nv-prog-pool-icon">{presetIcon(p)}</span>}
            <span className="nv-prog-pool-name">{p.name}</span>
            {!p.universal && <span className="nv-prog-pool-flag" title={t("prog.preset.perFixture")}>F</span>}
          </button>
        ))}
        <button className="nv-prog-pool-tile add" disabled={!canRecord} onClick={(e) => record(e.currentTarget)} title={t("prog.preset.recordHint", { fam: t("prog.fam." + family) })}>
          +
        </button>
      </div>
      {menu && (() => {
        const p = presets.find((x) => x.id === menu.id);
        if (!p) return null;
        return (
          <Menu
            anchor={menu.anchor}
            onClose={() => setMenu(null)}
            items={[
              { label: t("prog.preset.apply"), disabled: !selection.length, onClick: () => useProgrammer.getState().applyPreset(p) },
              { label: t("prog.common.rename"), onClick: () => setRename({ id: p.id, anchor: menu.anchor }) },
              { label: t("prog.preset.update"), disabled: !canRecord, onClick: () => updatePreset(p.id) },
              { label: t("prog.preset.updateUniversal"), disabled: !canRecord, onClick: () => updatePreset(p.id, "universal") },
              { label: t("prog.preset.updatePerFixture"), disabled: !canRecord, onClick: () => updatePreset(p.id, "perFixture") },
              "-",
              { label: t("prog.common.delete"), danger: true, onClick: () => deletePreset(p.id) },
            ]}
          />
        );
      })()}
      {rename && (
        <TextPrompt
          anchor={rename.anchor}
          title={t("prog.preset.name")}
          value={presets.find((p) => p.id === rename.id)?.name ?? ""}
          okLabel={t("prog.common.ok")}
          onSubmit={(v) => v && setPresetProps(rename.id, { name: v })}
          onClose={() => setRename(null)}
        />
      )}
    </div>
  );
}

const POOLS: PresetFamily[] = ["intensity", "color", "position", "beam", "gobo", "all"];

/** bottom area: several preset pools side by side */
export function PresetPools() {
  const t = useT();
  return (
    <div className="nv-prog-pools">
      {POOLS.map((f) => (
        <div key={f} className={"nv-prog-poolcol fam-" + f}>
          <div className="nv-prog-poolcol-head" style={{ color: FAM_VAR[f] }}>
            {t("prog.pool." + f)}
            {presetAttrs(f) === null && <span className="nv-prog-muted"> · {t("prog.pool.allHint")}</span>}
          </div>
          <PresetPool family={f} />
        </div>
      ))}
    </div>
  );
}
