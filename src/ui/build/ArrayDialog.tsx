import { useState } from "react";
import type { Vec3 } from "../../show/types.ts";
import { arrayArc, arrayGrid, arrayLine } from "../../app/sceneOps.ts";
import { useT } from "../../i18n/index.ts";
import { Modal } from "../common/Modal.tsx";
import { Button, Segmented } from "../common/Button.tsx";
import { Field } from "../common/Panel.tsx";
import { NumberField, Vec3Field } from "../common/NumberField.tsx";

type Kind = "line" | "arc" | "grid";

/** array / distribute copies of the selection: line with offset, arc around a centre, grid */
export function ArrayDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [kind, setKind] = useState<Kind>("line");
  const [count, setCount] = useState(3);
  const [offset, setOffset] = useState<Vec3>([1, 0, 0]);
  const [center, setCenter] = useState<Vec3>([0, 0, 0]);
  const [angle, setAngle] = useState(180);
  const [cols, setCols] = useState(4);
  const [rows, setRows] = useState(2);
  const [sx, setSx] = useState(1);
  const [sz, setSz] = useState(1);

  const apply = () => {
    if (kind === "line") arrayLine(count, offset);
    else if (kind === "arc") arrayArc(count, center, angle);
    else arrayGrid(cols, rows, sx, sz);
    onClose();
  };
  const setV = (set: (f: (p: Vec3) => Vec3) => void) => (axis: 0 | 1 | 2, v: number) =>
    set((p) => {
      const n = [...p] as Vec3;
      n[axis] = v;
      return n;
    });

  return (
    <Modal
      open
      title={t("array.title")}
      onClose={onClose}
      width={460}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" icon="array" onClick={apply}>
            {t("array.apply")}
          </Button>
        </>
      }
    >
      <Segmented<Kind>
        size="md"
        value={kind}
        onChange={setKind}
        options={[
          { value: "line", label: t("array.line") },
          { value: "arc", label: t("array.arc") },
          { value: "grid", label: t("array.grid") },
        ]}
      />
      <div className="nv-form-grid nv-form-grid-top">
        {kind !== "grid" && (
          <Field label={t("array.copies")}>
            <NumberField value={count} int step={1} min={1} max={256} onChange={(v) => setCount(v)} />
          </Field>
        )}
        {kind === "line" && (
          <Field label={t("array.offset")} wide hint={t("array.offsetHint")}>
            <Vec3Field value={offset} unit="m" onChange={setV(setOffset)} />
          </Field>
        )}
        {kind === "arc" && (
          <>
            <Field label={t("array.totalAngle")}>
              <NumberField value={angle} step={1} min={-360} max={360} unit="°" onChange={(v) => setAngle(v)} />
            </Field>
            <Field label={t("array.center")} wide hint={t("array.centerHint")}>
              <Vec3Field value={center} unit="m" onChange={setV(setCenter)} />
            </Field>
          </>
        )}
        {kind === "grid" && (
          <>
            <Field label={t("build.columns")}>
              <NumberField value={cols} int step={1} min={1} max={64} onChange={(v) => setCols(v)} />
            </Field>
            <Field label={t("array.rows")}>
              <NumberField value={rows} int step={1} min={1} max={64} onChange={(v) => setRows(v)} />
            </Field>
            <Field label={t("array.spacingX")}>
              <NumberField value={sx} step={0.05} unit="m" onChange={(v) => setSx(v)} />
            </Field>
            <Field label={t("array.spacingZ")}>
              <NumberField value={sz} step={0.05} unit="m" onChange={(v) => setSz(v)} />
            </Field>
          </>
        )}
      </div>
    </Modal>
  );
}
