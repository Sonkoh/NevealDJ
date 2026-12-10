import { create } from "zustand";
import { Icon } from "./icons.tsx";

export type ToastKind = "info" | "ok" | "warn" | "error";

interface ToastItem {
  id: number;
  text: string;
  kind: ToastKind;
  detail?: string;
}

const useToasts = create<{ list: ToastItem[] }>(() => ({ list: [] }));
let seq = 1;

/** show a toast notification (auto-dismissed) */
export function toast(text: string, kind: ToastKind = "info", opts?: { detail?: string; ms?: number }): void {
  const id = seq++;
  useToasts.setState((s) => ({ list: [...s.list.filter((x) => x.text !== text).slice(-4), { id, text, kind, detail: opts?.detail }] }));
  const ms = opts?.ms ?? (kind === "error" ? 6000 : kind === "warn" ? 4500 : 2800);
  window.setTimeout(() => dismiss(id), ms);
}

function dismiss(id: number) {
  useToasts.setState((s) => ({ list: s.list.filter((x) => x.id !== id) }));
}

const ICON: Record<ToastKind, string> = { info: "info", ok: "check", warn: "warning", error: "warning" };

export function ToastHost() {
  const list = useToasts((s) => s.list);
  return (
    <div className="nv-toasts" aria-live="polite">
      {list.map((tt) => (
        <div key={tt.id} className={"nv-toast nv-toast-" + tt.kind} onClick={() => dismiss(tt.id)}>
          <Icon name={ICON[tt.kind]} size={15} />
          <div className="nv-toast-text">
            <div>{tt.text}</div>
            {tt.detail && <div className="nv-toast-detail">{tt.detail}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}
