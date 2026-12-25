import { useEffect, useMemo, useRef, useState } from "react";
import type { LibraryEntry } from "../../../core/profile/types.ts";
import type { StageObjectType } from "../../../show/types.ts";
import { uid } from "../../../show/defaults.ts";
import { FLOOR_LIGHTS, PLAN_GOALS, PLAN_PRIORITIES, WALL_SIDES, type FixtureSpec, type PlanItem, type PlanWarning, type Proposal, type Room, type StageItem } from "../../../planner/types.ts";
import { propose, roleOf } from "../../../planner/layout.ts";
import { useApp } from "../../../app/store.ts";
import { useLive } from "../../../app/engineBridge.ts";
import { applyProposal, frameRoom, importableFixtures, importShowFixtures, plannerDoc, previewLights, specFromProfile, updatePlanner } from "../../../app/planner.ts";
import { kindIcon } from "../../../app/profiles.ts";
import { STAGE_TYPES } from "../../../app/stageCatalog.ts";
import { useT } from "../../../i18n/index.ts";
import "../../../i18n/planner.ts";
import { Button, IconButton, Segmented } from "../../common/Button.tsx";
import { Field } from "../../common/Panel.tsx";
import { NumberField } from "../../common/NumberField.tsx";
import { SearchInput, Select, Toggle, Badge } from "../../common/inputs.tsx";
import { Icon } from "../../common/icons.tsx";
import { toast } from "../../common/Toasts.tsx";
import { builtinEntries, libraryIndex, loadParsed, NEVEAL_MAN } from "../FixtureBrowser.tsx";
import { fitFeatures, RoomPlan } from "./RoomPlan.tsx";
import { ProposalPlan } from "./ProposalPlan.tsx";
import "./planner.css";

type Step = "room" | "items" | "proposals";
// survives switching tabs / workspaces
let lastStep: Step = "room";

export function PlannerPanel() {
  const t = useT();
  const [step, setStepState] = useState<Step>(lastStep);
  const setStep = (s: Step) => {
    lastStep = s;
    setStepState(s);
  };
  const items = useApp((s) => plannerDoc(s.show).items);
  const count = items.reduce((n, i) => n + i.qty, 0);
  return (
    <div className="nv-plan">
      <div className="nv-plan-steps" role="tablist">
        {(["room", "items", "proposals"] as Step[]).map((s, i) => (
          <button key={s} type="button" role="tab" aria-selected={s === step} className={"nv-plan-step" + (s === step ? " is-active" : "")} onClick={() => setStep(s)}>
            <b>{i + 1}</b> {t("plan.step." + s)}
            {s === "items" && count > 0 && <span className="nv-plan-count">{count}</span>}
          </button>
        ))}
      </div>
      {step === "room" ? <RoomStep onNext={() => setStep("items")} /> : step === "items" ? <ItemsStep onNext={() => setStep("proposals")} /> : <ProposalsStep onList={() => setStep("items")} />}
    </div>
  );
}

// ------------------------------------------------------------------ 1. room

const PRESETS: { id: string; w: number; d: number; h: number }[] = [
  { id: "home", w: 5, d: 4, h: 2.5 },
  { id: "bar", w: 8, d: 6, h: 3 },
  { id: "club", w: 14, d: 11, h: 4.5 },
  { id: "hall", w: 20, d: 14, h: 5 },
  { id: "theatre", w: 16, d: 22, h: 7 },
];

function RoomStep({ onNext }: { onNext: () => void }) {
  const t = useT();
  const room = useApp((s) => plannerDoc(s.show).room);
  const [sel, setSel] = useState<string | null>(null);
  const set = (r: Room) => updatePlanner({ room: fitFeatures(r) });
  const feature = room.features.find((f) => f.id === sel);
  const add = (kind: "door" | "column") => {
    const id = uid();
    set({ ...room, features: room.features.concat(kind === "door" ? { id, kind, wall: "front", pos: 0, w: 1 } : { id, kind, x: 0, z: 0, size: 0.4 }) });
    setSel(id);
  };
  return (
    <>
      <div className="nv-plan-body">
        <div className="nv-chips">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" className={"nv-chip" + (room.w === p.w && room.d === p.d && room.h === p.h ? " is-active" : "")} data-tip={`${p.w} × ${p.d} × ${p.h} m`} onClick={() => set({ ...room, w: p.w, d: p.d, h: p.h })}>
              {t("plan.preset." + p.id)}
            </button>
          ))}
        </div>
        <RoomPlan room={room} onChange={set} selected={sel} onSelect={setSel} />
        <div className="nv-plan-note">{t("plan.planHint")}</div>
        <div className="nv-form-grid">
          <Field label={t("plan.width")}>
            <NumberField value={room.w} step={0.1} min={2} max={60} precision={1} unit="m" onChange={(w) => set({ ...room, w })} />
          </Field>
          <Field label={t("plan.depth")}>
            <NumberField value={room.d} step={0.1} min={2} max={60} precision={1} unit="m" onChange={(d) => set({ ...room, d })} />
          </Field>
          <Field label={t("plan.height")}>
            <NumberField value={room.h} step={0.1} min={2} max={20} precision={1} unit="m" onChange={(h) => set({ ...room, h })} />
          </Field>
        </div>
        <div className="nv-plan-row">
          <Button size="sm" icon="plus" onClick={() => add("door")}>{t("plan.addDoor")}</Button>
          <Button size="sm" icon="plus" onClick={() => add("column")}>{t("plan.addColumn")}</Button>
        </div>
        {feature && (
          <div className="nv-plan-featrow">
            <strong>{t("plan." + feature.kind)}</strong>
            <NumberField
              label={t("plan.size")}
              value={feature.kind === "door" ? feature.w : feature.size}
              step={0.05}
              min={0.1}
              max={6}
              precision={2}
              unit="m"
              onChange={(v) => set({ ...room, features: room.features.map((f) => (f.id !== feature.id ? f : f.kind === "door" ? { ...f, w: v } : { ...f, size: v })) })}
            />
            <IconButton icon="trash" tip={t("plan.remove")} variant="danger" onClick={() => set({ ...room, features: room.features.filter((f) => f.id !== feature.id) })} />
          </div>
        )}
        <div className="nv-build-section">
          <div className="nv-build-section-title">{t("plan.wallsShown")}</div>
          <div className="nv-chips">
            {WALL_SIDES.map((s) => (
              <button key={s} type="button" aria-pressed={room.walls[s]} className={"nv-chip" + (room.walls[s] ? " is-active" : "")} onClick={() => set({ ...room, walls: { ...room.walls, [s]: !room.walls[s] } })}>
                {t("plan.side." + s)}
              </button>
            ))}
          </div>
        </div>
        <Toggle value={room.canHang} onChange={(canHang) => set({ ...room, canHang })} label={t("plan.canHang")} tip={t("plan.canHangTip")} />
      </div>
      <div className="nv-plan-foot">
        <Button variant="primary" onClick={onNext}>{t("plan.next")}</Button>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ 2. inventory

const QUICK_FX: [string, string, string][] = [
  ["par", "neveal:par-rgbw", "par"], ["beam", "neveal:beam-7r", "movinghead"], ["spot", "neveal:spot", "movinghead"], ["wash", "neveal:wash-zoom", "wash"], ["bar", "neveal:pixel-bar-12", "pixelbar"],
  ["strobe", "neveal:strobe", "strobe"], ["laser", "neveal:laser-rgb", "laser"], ["flower", "neveal:flower", "sun"], ["smoke", "neveal:smoke", "fog"], ["hazer", "neveal:hazer", "fog"],
];
/** sizes that make sense indoors (the stage catalog defaults are festival sized) */
const QUICK_STAGE: [StageObjectType, StageItem["params"]][] = [
  ["dj-booth", { w: 1.8, d: 0.8, h: 1.05 }], ["speaker", { w: 0.5, d: 0.5, h: 1.7 }], ["deck", { w: 2, d: 1, h: 0.4 }], ["screen", { w: 2, h: 1.125 }], ["truss", { length: 2, section: "box30" }],
  ["truss-tower", { height: 2.5, section: "box30" }], ["box", { w: 0.8, d: 0.8, h: 0.75 }], ["cylinder", { r: 0.35, h: 1.1 }], ["person", { h: 1.75 }], ["stairs", { w: 1, d: 0.6, h: 0.4, steps: 2 }],
];
const stageLabel = (type: StageObjectType): string => (type === "box" || type === "cylinder" ? "plan.t." + type : STAGE_TYPES[type].label);

function addFixture(profileId: string, name: string) {
  updatePlanner((d) => {
    const same = d.items.find((i) => i.kind === "fixture" && i.profileId === profileId);
    return { items: same ? d.items.map((i) => (i === same ? { ...i, qty: i.qty + 1 } : i)) : d.items.concat({ id: uid(), kind: "fixture", profileId, name, qty: 1 }) };
  });
}
function addStage(type: StageObjectType, params: StageItem["params"]) {
  updatePlanner((d) => {
    const same = d.items.find((i) => i.kind === "stage" && i.type === type);
    return { items: same ? d.items.map((i) => (i === same ? { ...i, qty: i.qty + 1 } : i)) : d.items.concat({ id: uid(), kind: "stage", type, params: { ...STAGE_TYPES[type].defaults, ...params }, qty: 1 }) };
  });
}

function ItemsStep({ onNext }: { onNext: () => void }) {
  const t = useT();
  const items = useApp((s) => plannerDoc(s.show).items);
  const show = useApp((s) => s.show);
  const importable = useMemo(() => [...importableFixtures(show).values()].reduce((n, l) => n + l.length, 0), [show]);
  const [query, setQuery] = useState("");
  const [lib, setLib] = useState<LibraryEntry[]>([]);
  useEffect(() => {
    let alive = true;
    libraryIndex().then((l) => alive && setLib(l)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const results = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    return builtinEntries().filter((e) => e.key !== "led-screen").concat(lib).filter((e) => {
      const hay = (e.manufacturer + " " + e.name + " " + e.categories.join(" ")).toLowerCase();
      return words.every((w) => hay.includes(w));
    }).slice(0, 40);
  }, [query, lib]);

  return (
    <>
      <div className="nv-plan-body">
        <SearchInput value={query} onChange={setQuery} placeholder={t("plan.search")} />
        {results ? (
          <div className="nv-plan-results">
            {results.map((e) => (
              <button key={e.id} type="button" className="nv-build-fxrow" onClick={() => addFixture(e.id, e.name)}>
                <Icon name="plus" size={13} />
                <span className="nv-build-fxrow-name">
                  <span className="nv-build-fxrow-man">{e.manufacturer === NEVEAL_MAN ? t("build.nevealGenerics") : e.manufacturer} </span>
                  {e.name}
                </span>
              </button>
            ))}
            {!results.length && <div className="nv-build-more">{t("build.noResults")}</div>}
          </div>
        ) : (
          <div className="nv-build-section">
            <div className="nv-build-section-title">{t("plan.quick")}</div>
            <div className="nv-plan-quick">
              {QUICK_FX.map(([k, id, icon]) => (
                <button key={id} type="button" onClick={() => addFixture(id, t("plan.q." + k))}><Icon name={icon} size={14} />{t("plan.q." + k)}</button>
              ))}
              {QUICK_STAGE.map(([type, params]) => (
                <button key={type} type="button" className="is-stage" onClick={() => addStage(type, params)}><Icon name={STAGE_TYPES[type].icon} size={14} />{t(stageLabel(type))}</button>
              ))}
            </div>
          </div>
        )}
        {importable > 0 && (
          <Button size="sm" icon="download" tip={t("plan.importTip")} onClick={() => importShowFixtures()}>{t("plan.import", { n: importable })}</Button>
        )}
        <div className="nv-plan-list">
          {items.map((i) => <ItemRow key={i.id} item={i} />)}
          {!items.length && (
            <div className="nv-plan-empty">
              <strong>{t("plan.listEmpty")}</strong>
              <span>{t("plan.listEmptyHint")}</span>
            </div>
          )}
        </div>
      </div>
      <div className="nv-plan-foot">
        <Button variant="primary" icon="wand" disabled={!items.length} onClick={onNext}>{t("plan.seeProposals")}</Button>
      </div>
    </>
  );
}

function ItemRow({ item }: { item: PlanItem }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const patch = (fn: (i: PlanItem) => PlanItem) => updatePlanner((d) => ({ items: d.items.map((i) => (i.id === item.id ? fn(i) : i)) }));
  const setQty = (qty: number) => patch((i) => ({ ...i, qty: Math.min(200, Math.max(1, Math.round(qty))) }));
  const name = item.kind === "fixture" ? item.name : t(stageLabel(item.type));
  const params = item.kind === "stage" ? STAGE_TYPES[item.type].params.filter((p) => p.kind === "num" && p.key !== "pixelPitch" && p.key !== "curvature") : [];
  return (
    <div className="nv-plan-item">
      <div className="nv-plan-item-main">
        <Icon name={item.kind === "stage" ? STAGE_TYPES[item.type].icon : "fixture"} size={15} />
        <span className="nv-plan-item-name" title={name}>{name}</span>
        {item.kind === "stage" && params.length > 0 && <IconButton icon="settings" size={13} active={open} tip={t("plan.editSize")} onClick={() => setOpen(!open)} />}
        <IconButton icon="minus" size={12} tip="−1" disabled={item.qty <= 1} onClick={() => setQty(item.qty - 1)} />
        <NumberField value={item.qty} int step={1} min={1} max={200} width={40} onChange={setQty} />
        <IconButton icon="plus" size={12} tip="+1" onClick={() => setQty(item.qty + 1)} />
        <IconButton icon="trash" size={13} variant="danger" tip={t("plan.remove")} onClick={() => updatePlanner((d) => ({ items: d.items.filter((i) => i.id !== item.id) }))} />
      </div>
      {open && item.kind === "stage" && (
        <div className="nv-form-grid nv-plan-item-size">
          {params.map((p) => (
            <Field key={p.key} label={t(p.label)}>
              <NumberField value={Number(item.params[p.key])} step={p.step} min={p.min} max={p.max} unit={p.unit} precision={2} onChange={(v) => patch((i) => (i.kind === "stage" ? { ...i, params: { ...i.params, [p.key]: v } } : i))} />
            </Field>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 3. proposals

function ProposalsStep({ onList }: { onList: () => void }) {
  const t = useT();
  const doc = useApp((s) => plannerDoc(s.show));
  const { items, room, goal, priority, suggestRig, showCrowd, suggestStage = true, floorLights = "auto", oneTruss = false } = doc;
  const [loaded, setLoaded] = useState<{ specs: Map<string, FixtureSpec>; raws: Record<string, unknown>; failed: string[] } | null>(null);
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [placed, setPlaced] = useState<Proposal | null>(null);
  const [lights, setLights] = useState(false);
  const layout = useLive((s) => s.layout);
  const scene = useApp((s) => s.show.stage);
  const onScene = useMemo(() => {
    const ids = new Set(scene.map((o) => o.id));
    return doc.applied?.stage.length && doc.applied.stage.every((id) => ids.has(id)) ? doc.applied.template : null;
  }, [scene, doc.applied]);

  // models used by the list
  const models = items.map((i) => (i.kind === "fixture" ? i.id + "=" + i.profileId : "")).filter(Boolean).join("|");
  useEffect(() => {
    let alive = true;
    const raws: Record<string, unknown> = {};
    const specs = new Map<string, FixtureSpec>();
    const failed: string[] = [];
    const inShow = useApp.getState().show.profiles;
    void Promise.all(
      items.map(async (i) => {
        if (i.kind !== "fixture") return;
        try {
          const r = await loadParsed(i.profileId);
          raws[i.profileId] = inShow[i.profileId] ?? r.raw;
          if (roleOf(r.profile.kind)) specs.set(i.id, specFromProfile(r.profile));
        } catch {
          failed.push(i.name);
        }
      }),
    ).then(() => alive && setLoaded({ specs, raws, failed }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [models]);

  useEffect(() => {
    if (!loaded) return;
    const h = setTimeout(() => setProposals(propose({ room, items, goal, priority, suggestRig, suggestStage, showCrowd, floorLights, oneTruss }, loaded.specs)), 60);
    return () => clearTimeout(h);
  }, [loaded, room, items, goal, priority, suggestRig, suggestStage, showCrowd, floorLights, oneTruss]);

  // re-send after every re-patch (the engine forgets it) and always switch off when leaving
  useEffect(() => {
    if (lights) previewLights(true);
  }, [lights, layout]);
  useEffect(() => {
    if (!lights) return;
    return () => previewLights(false);
  }, [lights]);

  const names = new Map(items.map((i) => [i.id, i.kind === "fixture" ? i.name : t(stageLabel(i.type))]));
  const apply = (p: Proposal) => {
    if (!loaded) return;
    applyProposal(p, loaded.raws);
    setPlaced(p);
    toast(t("plan.placed", { name: t("plan.tpl." + p.template) }), "ok");
  };

  return (
    <>
      <div className="nv-plan-body">
        <div className="nv-build-section">
          <div className="nv-build-section-title">{t("plan.lookingFor")}</div>
          <div className="nv-chips">
            {PLAN_GOALS.map((g) => (
              <button key={g} type="button" aria-pressed={g === goal} className={"nv-chip" + (g === goal ? " is-active" : "")} onClick={() => updatePlanner({ goal: g })}>{t("plan.goal." + g)}</button>
            ))}
          </div>
        </div>
        <Field label={t("plan.priority")}>
          <Select value={priority} options={PLAN_PRIORITIES.map((p) => ({ value: p, label: t("plan.priority." + p) }))} onChange={(p) => updatePlanner({ priority: p })} />
        </Field>
        {!oneTruss && <Field label={t("plan.floor")} hint={t("plan.floorHint." + floorLights)}>
          <Segmented value={floorLights} options={FLOOR_LIGHTS.map((v) => ({ value: v, label: t("plan.floor." + v) }))} onChange={(v) => updatePlanner({ floorLights: v })} />
        </Field>}
        <div className="nv-plan-toggles">
          <Toggle value={oneTruss} onChange={(v) => updatePlanner({ oneTruss: v })} label={t("plan.oneTruss")} tip={t("plan.oneTrussTip")} />
          <Toggle value={suggestRig} onChange={(v) => updatePlanner({ suggestRig: v })} label={t("plan.suggestRig")} tip={t("plan.suggestRigTip")} />
          <Toggle value={suggestStage} onChange={(v) => updatePlanner({ suggestStage: v })} label={t("plan.suggestStage")} tip={t("plan.suggestStageTip")} />
          <Toggle value={showCrowd} onChange={(v) => updatePlanner({ showCrowd: v })} label={t("plan.crowd")} />
        </div>
        {loaded?.failed.map((n) => <Warn key={n} text={`${n}: ${t("plan.noProfile")}`} />)}
        {!items.length ? (
          <div className="nv-plan-empty">
            <span>{t("plan.needItems")}</span>
            <Button size="sm" onClick={onList}>{t("plan.goToList")}</Button>
          </div>
        ) : !proposals || !loaded ? (
          <div className="nv-plan-note">{t("plan.computing")}</div>
        ) : proposals.length ? (
          proposals.map((p, i) => (
            <ProposalCard key={p.template} p={p} best={i === 0} room={room} specs={loaded.specs} names={names} state={onScene !== p.template ? "none" : placed === p ? "current" : "stale"} onApply={() => apply(p)} />
          ))
        ) : (
          <div className="nv-plan-note">{t("plan.none")}</div>
        )}
        {!!items.length && <div className="nv-plan-note">{t("plan.disclaimer")}</div>}
      </div>
      {onScene && (
        <div className="nv-plan-foot">
          <Button icon="bulb" active={lights} aria-pressed={lights} tip={t("plan.lightsTip")} onClick={() => setLights(!lights)}>{t("plan.lights")}</Button>
          <Button icon="camera" onClick={() => frameRoom(room)}>{t("plan.frame")}</Button>
        </div>
      )}
    </>
  );
}

function Warn({ text }: { text: string }) {
  return (
    <div className="nv-plan-warn">
      <Icon name="warning" size={12} />
      <span>{text}</span>
    </div>
  );
}

function ProposalCard({ p, best, room, specs, names, state, onApply }: { p: Proposal; best: boolean; room: Room; specs: Map<string, FixtureSpec>; names: Map<string, string>; state: "none" | "current" | "stale"; onApply: () => void }) {
  const t = useT();
  const missing = Object.entries(p.unplaced).map(([id, n]) => `${n}× ${names.get(id) ?? "?"}`).join(", ");
  const warn = (w: PlanWarning): string => t("plan.w." + w.key, { ...w.vars, list: missing, name: w.vars?.type ? t(stageLabel(w.vars.type as StageObjectType)) : "" });
  return (
    <article className={"nv-plan-card" + (state !== "none" ? " is-applied" : "")}>
      <button type="button" className="nv-plan-card-view" onClick={onApply} aria-label={t("plan.place") + ": " + t("plan.tpl." + p.template)}>
        <ProposalPlan p={p} room={room} specs={specs} />
      </button>
      <header>
        <strong>{t("plan.tpl." + p.template)}</strong>
        {state !== "none" ? <Badge tone="ok">{t("plan.applied")}</Badge> : best && <Badge tone="accent">{t("plan.best")}</Badge>}
        <span className="nv-plan-score" data-tip={t("plan.scoreTip")}>{Math.round(p.score * 100)}%</span>
      </header>
      <p>{t(`plan.tpl.${p.template}.d`)}</p>
      <div className="nv-plan-metrics">
        {p.keyMetrics.map((m) => (
          <div key={m}>
            <span>{t("plan.m." + m)}</span>
            <i><b style={{ width: Math.round(p.metrics[m] * 100) + "%" }} /></i>
          </div>
        ))}
      </div>
      <div className="nv-plan-facts">
        <span>{t("plan.freeArea", { n: p.freeArea.toFixed(0) })}</span>
        {p.hungWeight > 0 && <span>{t("plan.hung", { n: Math.ceil(p.hungWeight) })}</span>}
      </div>
      {p.extras.length > 0 && <div className="nv-plan-extra">{t("plan.extra", { list: p.extras.map((e) => t("plan.x." + e.type, { n: e.count, s: e.size })).join(", ") })}</div>}
      {p.warnings.map((w) => <Warn key={w.key + JSON.stringify(w.vars)} text={warn(w)} />)}
      {state !== "current" && <Button size="sm" variant={best || state === "stale" ? "primary" : "default"} icon={state === "stale" ? "refresh" : "cube"} onClick={onApply}>{t(state === "stale" ? "plan.replace" : "plan.place")}</Button>}
    </article>
  );
}
