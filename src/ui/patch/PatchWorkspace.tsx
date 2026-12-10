import { useMemo, useRef, useState } from "react";
import type { WorkspaceDef } from "../workspace.ts";
import { useApp } from "../../app/store.ts";
import { useProfiles } from "../../app/profiles.ts";
import { findPatchIssues } from "../../app/patchUtils.ts";
import { autoAddress, deleteSelection, unpatch } from "../../app/sceneOps.ts";
import { useT } from "../../i18n/index.ts";
import { Button } from "../common/Button.tsx";
import { SearchInput, Badge } from "../common/inputs.tsx";
import { Splitter } from "../common/Splitter.tsx";
import { Tabs } from "../common/Tabs.tsx";
import { DockSlot } from "../common/FloatingWindow.tsx";
import { registerPanel } from "../common/floating.ts";
import { promptDialog } from "../common/Modal.tsx";
import { toast } from "../common/Toasts.tsx";
import { useBuild } from "../build/buildStore.ts";
import { PatchTable } from "./PatchTable.tsx";
import { DmxMonitor, UniverseMap } from "./UniverseGrid.tsx";
import "./patch.css";

registerPanel({ id: "patch.universeMap", titleKey: "patch.universeMap", icon: "map", component: UniverseMap, defaultSize: { w: 760, h: 420 } });
registerPanel({ id: "patch.dmxMonitor", titleKey: "patch.dmxMonitor", icon: "monitor", component: DmxMonitor, defaultSize: { w: 820, h: 460 } });

function PatchMain() {
  const t = useT();
  const fixtures = useApp((s) => s.show.fixtures);
  const selection = useApp((s) => s.selection.fixtures);
  const profiles = useProfiles();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"map" | "monitor">(() => (localStorage.getItem("neveal.patch.tab") as "map" | "monitor") || "map");
  const [bottomH, setBottomH] = useState(() => Number(localStorage.getItem("neveal.patch.bottomH")) || 330);
  const base = useRef(bottomH);
  const issues = useMemo(() => findPatchIssues(fixtures, profiles), [fixtures, profiles]);
  const nIssues = new Set([...issues.overlap, ...issues.overflow]).size;
  const totalCh = useMemo(() => {
    let n = 0;
    for (const f of fixtures) if (f.universe > 0) n += profiles.get(f.profileId)?.modes.find((m) => m.name === f.mode)?.channelCount ?? 0;
    return n;
  }, [fixtures, profiles]);
  const nUnis = useMemo(() => new Set(fixtures.filter((f) => f.universe > 0).map((f) => f.universe)).size, [fixtures]);

  const patchFrom = async () => {
    const v = await promptDialog({ title: t("patch.patchFrom"), message: t("patch.patchFromMsg", { n: selection.length }), defaultValue: "1.001" });
    if (!v) return;
    const m = /^(\d+)(?:[.:/](\d+))?$/.exec(v.trim());
    if (!m) {
      toast(t("patch.badAddress"), "warn");
      return;
    }
    const n = autoAddress(selection, Number(m[1]), m[2] ? Math.max(1, Math.min(512, Number(m[2]))) : 1);
    toast(t("insp.autoAddressed", { n }), "ok");
  };

  return (
    <div className="nv-patch">
      <div className="nv-patch-toolbar">
        <SearchInput value={query} onChange={setQuery} placeholder={t("patch.search")} className="nv-patch-search" />
        <div className="nv-patch-stats">
          <Badge>{t("patch.statFixtures", { n: fixtures.length })}</Badge>
          <Badge>{t("patch.statChannels", { n: totalCh })}</Badge>
          <Badge>{t("patch.statUniverses", { n: nUnis })}</Badge>
          {nIssues > 0 ? <Badge tone="danger">{t("patch.statConflicts", { n: nIssues })}</Badge> : fixtures.length > 0 && <Badge tone="ok">{t("patch.noConflicts")}</Badge>}
        </div>
        <div className="nv-flex" />
        <Button
          icon="plus"
          onClick={() => {
            useBuild.setState({ paletteTab: "fixtures" });
            useApp.getState().setWorkspace("build");
          }}
        >
          {t("patch.addFixtures")}
        </Button>
        <Button icon="wand" disabled={!selection.length} onClick={() => toast(t("insp.autoAddressed", { n: autoAddress(selection) }), "ok")} tip={t("insp.autoAddressTip")}>
          {t("build.autoAddress")}
        </Button>
        <Button icon="target" disabled={!selection.length} onClick={patchFrom}>
          {t("patch.patchFrom")}
        </Button>
        <Button icon="x" disabled={!selection.length} onClick={() => unpatch(selection)}>
          {t("patch.unpatch")}
        </Button>
        <Button icon="trash" variant="danger" disabled={!selection.length} onClick={() => deleteSelection()}>
          {t("edit.delete")}
        </Button>
      </div>
      <div className="nv-patch-top">
        <PatchTable query={query} />
      </div>
      <Splitter
        direction="y"
        invert
        onDrag={(d) => setBottomH(Math.max(140, Math.min(window.innerHeight - 260, base.current + d)))}
        onEnd={() =>
          setBottomH((v) => {
            base.current = v;
            localStorage.setItem("neveal.patch.bottomH", String(v));
            return v;
          })
        }
      />
      <div className="nv-patch-bottom" style={{ height: bottomH }}>
        <Tabs
          value={tab}
          onChange={(v) => {
            setTab(v);
            localStorage.setItem("neveal.patch.tab", v);
          }}
          tabs={[
            { id: "map", label: t("patch.universeMap"), icon: "map" },
            { id: "monitor", label: t("patch.dmxMonitor"), icon: "monitor" },
          ]}
        />
        <div className="nv-patch-bottom-body">
          <DockSlot key={tab} panelId={tab === "map" ? "patch.universeMap" : "patch.dmxMonitor"} />
        </div>
      </div>
    </div>
  );
}

export const PatchWorkspace: WorkspaceDef = {
  main: PatchMain,
  hideViewport: true,
};
