import type { StageObjectType } from "../../show/types.ts";
import { useT } from "../../i18n/index.ts";
import { STAGE_TOOL_ORDER, STAGE_TYPES, TRUSS_SECTIONS } from "../../app/stageCatalog.ts";
import { Icon } from "../common/icons.tsx";
import { Segmented } from "../common/Button.tsx";
import { NumberField } from "../common/NumberField.tsx";
import { Toggle } from "../common/inputs.tsx";
import { DND_MIME } from "../shell/Viewport.tsx";
import { startPlacing, useBuild, type Placing } from "./buildStore.ts";

function isActive(p: Placing | null, type: StageObjectType, params?: Record<string, unknown>): boolean {
  if (!p || p.kind !== "stage" || p.type !== type) return false;
  if (!params) return true;
  return Object.keys(params).every((k) => p.params[k] === params[k]);
}

function Tool({ type, params, label, icon, sub }: { type: StageObjectType; params?: Record<string, number | string | boolean>; label: string; icon: string; sub?: string }) {
  const placing = useBuild((s) => s.placing);
  const active = isActive(placing, type, params);
  const payload = (): Placing => ({ kind: "stage", type, params: params ?? {}, label });
  return (
    <button
      type="button"
      className={"nv-build-tool" + (active ? " is-active" : "")}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DND_MIME, JSON.stringify(payload()));
        e.dataTransfer.effectAllowed = "copy";
      }}
      onClick={() => startPlacing(active ? null : payload())}
    >
      <Icon name={icon} size={22} strokeWidth={1.4} />
      <span className="nv-build-tool-label">{label}</span>
      {sub && <span className="nv-build-tool-sub">{sub}</span>}
    </button>
  );
}

export function StagePalette() {
  const t = useT();
  const section = useBuild((s) => s.trussSection);
  const elevation = useBuild((s) => s.trussElevation);
  const sticky = useBuild((s) => s.sticky);
  const placing = useBuild((s) => s.placing);
  const others = STAGE_TOOL_ORDER.filter((x) => x !== "truss");
  return (
    <div className="nv-build-palette">
      <div className="nv-build-hint">
        <Icon name="info" size={13} />
        <span>{placing ? t("build.placingHint", { name: placing.label }) : t("build.paletteHint")}</span>
      </div>

      <div className="nv-build-section">
        <div className="nv-build-section-title">
          <Icon name="truss" size={14} /> {t("stage.truss")}
        </div>
        <div className="nv-build-truss-opts">
          <Segmented value={section} options={TRUSS_SECTIONS.map((s) => ({ value: s.value, label: s.label }))} onChange={(v) => useBuild.setState({ trussSection: v })} />
          <NumberField label={t("build.hangHeight")} value={elevation} step={0.25} min={0.5} max={40} unit="m" precision={2} onChange={(v) => useBuild.setState({ trussElevation: v })} width={128} tip={t("build.hangHeightTip")} />
        </div>
        <div className="nv-build-tools nv-build-tools-4">
          {[1, 2, 3, 4].map((len) => (
            <Tool key={len} type="truss" params={{ length: len, section }} label={len + " m"} icon="truss" sub={TRUSS_SECTIONS.find((s) => s.value === section)?.label} />
          ))}
        </div>
      </div>

      <div className="nv-build-section">
        <div className="nv-build-section-title">
          <Icon name="cube" size={14} /> {t("build.objects")}
        </div>
        <div className="nv-build-tools">
          {others.map((type) => {
            const def = STAGE_TYPES[type];
            const params = type === "truss-tower" ? { section } : undefined;
            return <Tool key={type} type={type} params={params} label={t(def.label)} icon={def.icon} />;
          })}
        </div>
      </div>

      <div className="nv-build-section nv-build-section-row">
        <Toggle value={sticky} onChange={(v) => useBuild.setState({ sticky: v })} label={t("build.sticky")} tip={t("build.stickyTip")} />
      </div>
    </div>
  );
}
