import { useState } from "react";
import { useApp } from "../../app/store.ts";
import { selectGroup } from "../../app/selection.ts";
import { deleteGroup, moveGroup, recordGroup, setGroupProps } from "../../app/cues.ts";
import { useT } from "../../i18n/index.ts";
import { Menu, TextPrompt, anchorOf } from "./widgets/Popover.tsx";
import type { Anchor } from "./widgets/Popover.tsx";

export const TAG_COLORS = ["#ff4d5e", "#ff9f43", "#f5d742", "#39d98a", "#22d3ee", "#43b0ff", "#7c5cff", "#ff5fa2", "#8892a6"];

export function GroupsPool() {
  const t = useT();
  const groups = useApp((s) => s.show.groups);
  const selection = useApp((s) => s.selection.fixtures);
  const [menu, setMenu] = useState<{ id: string; anchor: Anchor } | null>(null);
  const [rename, setRename] = useState<{ id: string; anchor: Anchor } | null>(null);
  const selKey = selection.join(",");

  const doRecord = (e: { currentTarget: Element }) => {
    const id = recordGroup();
    if (id) setRename({ id, anchor: anchorOf(e.currentTarget) });
  };

  return (
    <div className="nv-prog-groups">
      <div className="nv-prog-panel-head">
        <span className="nv-prog-panel-title">{t("prog.groups.title")}</span>
        <button className="nv-prog-btn sm" disabled={!selection.length} onClick={doRecord} title={t("prog.groups.recordHint")}>
          + {t("prog.groups.record")}
        </button>
      </div>
      <div className="nv-prog-pool-grid">
        {groups.map((g) => {
          const exact = g.fixtureIds.join(",") === selKey;
          return (
            <button
              key={g.id}
              className={"nv-prog-pool-tile group" + (exact ? " current" : "")}
              style={{ ["--tile-color" as string]: g.color ?? "var(--accent)" }}
              onClick={(e) => selectGroup(g.id, e.ctrlKey || e.metaKey ? "add" : e.altKey ? "remove" : "replace")}
              onDoubleClick={(e) => setRename({ id: g.id, anchor: anchorOf(e.currentTarget) })}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ id: g.id, anchor: { x: e.clientX, y: e.clientY } }); }}
              title={t("prog.groups.tileHint")}
              draggable
              onDragStart={(e) => e.dataTransfer.setData("application/x-neveal", JSON.stringify({ kind: "group", id: g.id }))}
            >
              <span className="nv-prog-pool-name">{g.name}</span>
              <span className="nv-prog-pool-sub">{g.fixtureIds.length}</span>
            </button>
          );
        })}
        <button className="nv-prog-pool-tile add" disabled={!selection.length} onClick={doRecord} title={t("prog.groups.recordHint")}>+</button>
      </div>
      {menu && (() => {
        const g = groups.find((x) => x.id === menu.id);
        if (!g) return null;
        const idx = groups.indexOf(g);
        return (
          <Menu
            anchor={menu.anchor}
            onClose={() => setMenu(null)}
            items={[
              { label: t("prog.common.rename"), onClick: () => setRename({ id: g.id, anchor: menu.anchor }) },
              { label: t("prog.groups.update"), disabled: !selection.length, onClick: () => setGroupProps(g.id, { fixtureIds: selection.slice() }) },
              { label: t("prog.groups.addSel"), disabled: !selection.length, onClick: () => setGroupProps(g.id, { fixtureIds: [...new Set([...g.fixtureIds, ...selection])] }) },
              "-",
              ...TAG_COLORS.map((c, i) => ({ label: t("prog.color.tag" + i), swatch: c, checked: g.color === c, onClick: () => setGroupProps(g.id, { color: c }) })),
              "-",
              { label: t("prog.common.moveLeft"), disabled: idx === 0, onClick: () => moveGroup(g.id, idx - 1) },
              { label: t("prog.common.moveRight"), disabled: idx === groups.length - 1, onClick: () => moveGroup(g.id, idx + 1) },
              "-",
              { label: t("prog.common.delete"), danger: true, onClick: () => deleteGroup(g.id) },
            ]}
          />
        );
      })()}
      {rename && (
        <TextPrompt
          anchor={rename.anchor}
          title={t("prog.groups.name")}
          value={groups.find((g) => g.id === rename.id)?.name ?? ""}
          okLabel={t("prog.common.ok")}
          onSubmit={(v) => v && setGroupProps(rename.id, { name: v })}
          onClose={() => setRename(null)}
        />
      )}
    </div>
  );
}
