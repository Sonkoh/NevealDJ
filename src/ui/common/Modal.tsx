import { useEffect, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import { Button } from "./Button.tsx";
import { IconButton } from "./Button.tsx";
import { t, useT } from "../../i18n/index.ts";

export interface ModalProps {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  width?: number;
  children?: ReactNode;
  icon?: ReactNode;
  className?: string;
}

/** centred modal dialog with backdrop. Esc closes. */
export function Modal({ open, title, onClose, footer, width = 520, children, className }: ModalProps) {
  const tt = useT();
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);
  useEffect(() => {
    if (open) {
      const el = boxRef.current?.querySelector<HTMLElement>("[autofocus], input, select, button.nv-btn-primary");
      el?.focus();
    }
  }, [open]);
  if (!open) return null;
  return (
    <div className="nv-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"nv-modal" + (className ? " " + className : "")} style={{ width }} ref={boxRef} role="dialog" aria-modal="true">
        <header className="nv-modal-head">
          <h2>{title}</h2>
          <IconButton icon="x" tip={tt("common.close")} onClick={onClose} />
        </header>
        <div className="nv-modal-body">{children}</div>
        {footer && <footer className="nv-modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ imperative dialogs

interface DialogReq {
  id: number;
  kind: "confirm" | "prompt" | "alert";
  title: string;
  message?: string;
  okLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  defaultValue?: string;
  /** extra third button (e.g. "Don't save") */
  altLabel?: string;
  resolve: (v: unknown) => void;
}

const useDialogs = create<{ list: DialogReq[] }>(() => ({ list: [] }));
let dialogSeq = 1;

function pushDialog(d: Omit<DialogReq, "id" | "resolve">): Promise<unknown> {
  return new Promise((resolve) => {
    const req: DialogReq = { ...d, id: dialogSeq++, resolve };
    useDialogs.setState((s) => ({ list: [...s.list, req] }));
  });
}
function closeDialog(id: number, v: unknown) {
  const d = useDialogs.getState().list.find((x) => x.id === id);
  useDialogs.setState((s) => ({ list: s.list.filter((x) => x.id !== id) }));
  d?.resolve(v);
}

export function confirmDialog(opts: { title: string; message?: string; okLabel?: string; cancelLabel?: string; danger?: boolean }): Promise<boolean> {
  return pushDialog({ kind: "confirm", ...opts }) as Promise<boolean>;
}
/** three-way: resolves "ok" | "alt" | "cancel" */
export function choiceDialog(opts: { title: string; message?: string; okLabel: string; altLabel: string; cancelLabel?: string; danger?: boolean }): Promise<"ok" | "alt" | "cancel"> {
  return pushDialog({ kind: "confirm", ...opts }) as Promise<"ok" | "alt" | "cancel">;
}
export function promptDialog(opts: { title: string; message?: string; defaultValue?: string; okLabel?: string }): Promise<string | null> {
  return pushDialog({ kind: "prompt", ...opts }) as Promise<string | null>;
}
export function alertDialog(opts: { title: string; message?: string }): Promise<void> {
  return pushDialog({ kind: "alert", ...opts }) as Promise<void>;
}

function DialogView({ d }: { d: DialogReq }) {
  const [text, setText] = useState(d.defaultValue ?? "");
  const three = d.altLabel != null;
  const cancel = () => closeDialog(d.id, d.kind === "prompt" ? null : three ? "cancel" : false);
  const ok = () => closeDialog(d.id, d.kind === "prompt" ? text : three ? "ok" : true);
  return (
    <Modal
      open
      title={d.title}
      onClose={cancel}
      width={420}
      footer={
        <>
          {three && (
            <Button variant="danger" onClick={() => closeDialog(d.id, "alt")} className="nv-modal-alt">
              {d.altLabel}
            </Button>
          )}
          {d.kind !== "alert" && <Button onClick={cancel}>{d.cancelLabel ?? t("common.cancel")}</Button>}
          <Button variant={d.danger && !three ? "danger" : "primary"} onClick={ok}>
            {d.okLabel ?? t("common.ok")}
          </Button>
        </>
      }
    >
      {d.message && <p className="nv-dialog-msg">{d.message}</p>}
      {d.kind === "prompt" && (
        <input
          className="nv-input"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") ok();
            if (e.key === "Escape") cancel();
          }}
        />
      )}
    </Modal>
  );
}

export function DialogHost() {
  const list = useDialogs((s) => s.list);
  return (
    <>
      {list.map((d) => (
        <DialogView key={d.id} d={d} />
      ))}
    </>
  );
}
