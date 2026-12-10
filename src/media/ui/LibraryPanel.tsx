import { useMemo, useState } from "react";
import "../../i18n/media.ts";
import "./media.css";
import { useT } from "../../i18n/index.ts";
import { useApp } from "../../app/store.ts";
import type { MediaItem } from "../../show/types.ts";
import { platform } from "../../platform/index.ts";
import { Button, ColorSwatch, Empty, Field, IconButton, Modal, NumberField, Panel, Select, TextField, confirmDialog, openContextMenu, promptDialog, toast, Icon } from "../../ui/common/index.ts";
import { GENERATORS, GENERATOR_BY_ID, defaultParams, type GeneratorDef, type GenParamDef } from "../generators.ts";
import { newId, removeMedia, updateMedia } from "../model.ts";
import { MediaThumb } from "./Thumb.tsx";
import { editShow, useMediaUi } from "./uiState.ts";

export const MEDIA_DND = "application/x-neveal-media";

function stripExt(n: string): string {
  return n.replace(/\.[a-z0-9]{2,5}$/i, "");
}

async function addFile(kind: "video" | "image"): Promise<void> {
  try {
    const f = await platform.pickMediaFile(kind);
    if (!f) return;
    // desktop: store the PATH (portable, resolved with platform.mediaUrl at load); browser: the session blob URL
    const item: MediaItem = { id: newId(), name: stripExt(f.name), kind, src: platform.isDesktop ? f.path : f.url };
    useApp.getState().updateShow((s) => ({ ...s, media: [...s.media, item] }), "media.add");
    useMediaUi.setState({ mediaId: item.id });
  } catch (e) {
    toast(String(e instanceof Error ? e.message : e), "error");
  }
}

function addGenerator(g: GeneratorDef, name: string): void {
  const item: MediaItem = { id: newId(), name, kind: "generator", generator: g.id, params: defaultParams(g) };
  useApp.getState().updateShow((s) => ({ ...s, media: [...s.media, item] }), "media.add");
  useMediaUi.setState({ mediaId: item.id });
}

async function renameItem(m: MediaItem, t: (k: string) => string): Promise<void> {
  const name = await promptDialog({ title: t("media.rename"), defaultValue: m.name });
  if (name && name.trim()) useApp.getState().updateShow((s) => updateMedia(s, m.id, (x) => ({ ...x, name: name.trim() })), "media.rename");
}

async function deleteItem(m: MediaItem, t: (k: string, v?: Record<string, string>) => string): Promise<void> {
  const ok = await confirmDialog({ title: t("media.delete"), message: t("media.confirmDelete", { name: m.name }), danger: true, okLabel: t("media.delete") });
  if (!ok) return;
  useApp.getState().updateShow((s) => removeMedia(s, m.id), "media.delete");
  if (useMediaUi.getState().mediaId === m.id) useMediaUi.setState({ mediaId: null });
}

function duplicateItem(m: MediaItem): void {
  const copy: MediaItem = { ...m, id: newId(), name: m.name + " 2", params: m.params ? { ...m.params } : undefined };
  useApp.getState().updateShow((s) => ({ ...s, media: [...s.media, copy] }), "media.duplicate");
}

function GeneratorGallery({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const items = useMemo<MediaItem[]>(() => GENERATORS.map((g) => ({ id: "gal:" + g.id, name: g.id, kind: "generator", generator: g.id, params: defaultParams(g) })), []);
  return (
    <Modal open={open} title={t("media.generators")} onClose={onClose} width={720}>
      <div className="nv-media-gallery">
        {open &&
          items.map((it) => (
            <button
              key={it.id}
              type="button"
              className="nv-media-galitem"
              onClick={() => {
                addGenerator(GENERATOR_BY_ID.get(it.generator!)!, t("media.gen." + it.generator));
                onClose();
              }}
            >
              <MediaThumb item={it} w={160} h={90} />
              <span>{t("media.gen." + it.generator)}</span>
            </button>
          ))}
      </div>
    </Modal>
  );
}

export function LibraryPanel() {
  const t = useT();
  const media = useApp((s) => s.show.media);
  const sel = useMediaUi((s) => s.mediaId);
  const [gallery, setGallery] = useState(false);
  const selected = media.find((m) => m.id === sel) ?? null;
  return (
    <div className="nv-media-col">
      <Panel
        title={t("media.library")}
        icon="layers"
        fill
        actions={
          <>
            <IconButton icon="play" tip={t("media.addVideo")} onClick={() => void addFile("video")} />
            <IconButton icon="camera" tip={t("media.addImage")} onClick={() => void addFile("image")} />
            <IconButton icon="wand" tip={t("media.addGenerator")} onClick={() => setGallery(true)} />
          </>
        }
      >
        {media.length === 0 ? (
          <Empty icon="screen" title={t("media.empty")}>
            <div className="nv-media-row">
              <Button size="sm" icon="wand" onClick={() => setGallery(true)}>
                {t("media.addGenerator")}
              </Button>
              <Button size="sm" icon="play" onClick={() => void addFile("video")}>
                {t("media.addVideo")}
              </Button>
            </div>
          </Empty>
        ) : (
          <>
            <div className="nv-media-hint">{t("media.dragHint")}</div>
            <div className="nv-media-lib">
              {media.map((m) => (
                <div
                  key={m.id}
                  className={"nv-media-card" + (m.id === sel ? " is-active" : "")}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(MEDIA_DND, m.id);
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                  onClick={() => useMediaUi.setState({ mediaId: m.id })}
                  onDoubleClick={() => void renameItem(m, t)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openContextMenu(e, [
                      { label: t("media.rename"), icon: "settings", onClick: () => void renameItem(m, t) },
                      { label: t("media.duplicate"), icon: "copy", onClick: () => duplicateItem(m) },
                      { sep: true },
                      { label: t("media.delete"), icon: "trash", danger: true, onClick: () => void deleteItem(m, t) },
                    ]);
                  }}
                >
                  <MediaThumb item={m} w={128} h={72} />
                  <div className="nv-media-card-meta">
                    <Icon name={m.kind === "video" ? "play" : m.kind === "image" ? "camera" : "wand"} size={11} />
                    <span className="nv-media-card-name" title={m.name}>
                      {m.name}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Panel>
      <Panel title={t("media.params")} icon="sliders" collapsible storageKey="media.params">
        {selected ? <ParamEditor item={selected} /> : <div className="nv-media-hint">{t("media.noSelection")}</div>}
      </Panel>
      <GeneratorGallery open={gallery} onClose={() => setGallery(false)} />
    </div>
  );
}

function ParamEditor({ item }: { item: MediaItem }) {
  const t = useT();
  const g = item.generator ? GENERATOR_BY_ID.get(item.generator) : undefined;
  const set = (key: string, v: number | string, phase: "live" | "commit" = "commit") =>
    editShow((s) => updateMedia(s, item.id, (m) => ({ ...m, params: { ...(m.params ?? {}), [key]: v } })), "media.param", phase);
  return (
    <div className="nv-media-form">
      <Field label={t("media.rename")}>
        <TextField value={item.name} onCommit={(v) => v.trim() && editShow((s) => updateMedia(s, item.id, (m) => ({ ...m, name: v.trim() })), "media.rename")} />
      </Field>
      {item.kind !== "generator" && (
        <Field label={t("media.kind." + item.kind)}>
          <span className="nv-media-path" title={item.src}>
            {item.src}
          </span>
        </Field>
      )}
      {g && g.params.map((p) => <ParamRow key={p.key} p={p} value={item.params?.[p.key] ?? p.def} onChange={(v, ph) => set(p.key, v, ph)} />)}
    </div>
  );
}

function ParamRow({ p, value, onChange }: { p: GenParamDef; value: number | string; onChange: (v: number | string, phase: "live" | "commit") => void }) {
  const t = useT();
  const label = t("media.p." + p.key);
  if (p.type === "color") return <Field label={label}>{<ColorSwatch value={String(value)} onChange={(hex) => onChange(hex, "commit")} />}</Field>;
  if (p.type === "text") return <Field label={label}>{<TextField value={String(value)} onCommit={(v) => onChange(v, "commit")} />}</Field>;
  if (p.type === "select")
    return (
      <Field label={label}>
        <Select value={Number(value)} options={(p.options ?? []).map((o) => ({ value: o.value, label: t(o.label) }))} onChange={(v) => onChange(v, "commit")} />
      </Field>
    );
  const n = typeof value === "number" ? value : parseFloat(String(value));
  const step = p.step ?? 0.01;
  return (
    <Field label={label}>
      <NumberField value={Number.isFinite(n) ? n : (p.def as number)} min={p.min} max={p.max} step={step} precision={step >= 1 ? 0 : 2} onChange={(v, ph) => onChange(v, ph)} />
    </Field>
  );
}
