import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons.tsx";
import { useT } from "../../i18n/index.ts";

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  disabled?: boolean;
}

export function Select<T extends string | number>({ value, options, onChange, className, disabled, tip, placeholder, width }: { value: T | null; options: SelectOption<T>[]; onChange: (v: T) => void; className?: string; disabled?: boolean; tip?: string; placeholder?: string; width?: number | string }) {
  const idx = value == null ? -1 : options.findIndex((o) => o.value === value);
  return (
    <div className={"nv-select" + (className ? " " + className : "")} data-tip={tip} style={width != null ? { width } : undefined}>
      <select
        value={idx}
        disabled={disabled}
        onChange={(e) => {
          const o = options[Number(e.target.value)];
          if (o) onChange(o.value);
        }}
      >
        {idx < 0 && <option value={-1}>{placeholder ?? "—"}</option>}
        {options.map((o, i) => (
          <option key={String(o.value) + i} value={i} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="chevronsUpDown" size={14} strokeWidth={2.6} className="nv-select-caret" />
    </div>
  );
}

export function Toggle({ value, onChange, label, disabled, tip, mixed }: { value: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean; tip?: string; mixed?: boolean }) {
  return (
    <label className={"nv-toggle" + (disabled ? " is-disabled" : "") + (mixed ? " is-mixed" : "")} data-tip={tip}>
      <input type="checkbox" checked={value} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="nv-toggle-track">
        <span className="nv-toggle-knob" />
      </span>
      {label != null && <span className="nv-toggle-label">{label}</span>}
    </label>
  );
}

export function Checkbox({ value, onChange, label, disabled }: { value: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className={"nv-check" + (disabled ? " is-disabled" : "")}>
      <input type="checkbox" checked={value} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="nv-check-box">{value && <Icon name="check" size={11} strokeWidth={2.6} />}</span>
      {label != null && <span>{label}</span>}
    </label>
  );
}

export const SWATCHES = ["#ffffff", "#ff3b3b", "#ff8a00", "#ffd400", "#2ee86b", "#00d5ff", "#2f6bff", "#8f4bff", "#ff3fb4", "#7c5cff", "#1b1d22", "#3a3f4a", "#6b7280", "#c8ccd4"];

/** colour swatch button that opens the native colour picker; optional quick palette */
export function ColorSwatch({ value, onChange, size = 22, palette, tip }: { value: string; onChange: (hex: string) => void; size?: number; palette?: string[]; tip?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);
  return (
    <div className="nv-swatch-wrap" ref={ref} data-tip={tip}>
      <button type="button" className="nv-swatch" style={{ width: size, height: size, background: value }} onClick={() => (palette ? setOpen(!open) : undefined)}>
        {!palette && <input type="color" value={normHex(value)} onChange={(e) => onChange(e.target.value)} />}
      </button>
      {open && palette && (
        <div className="nv-swatch-pop">
          {palette.map((c) => (
            <button key={c} type="button" className={"nv-swatch-cell" + (c === value ? " is-active" : "")} style={{ background: c }} onClick={() => { onChange(c); setOpen(false); }} />
          ))}
          <label className="nv-swatch-cell nv-swatch-custom">
            <Icon name="plus" size={12} />
            <input type="color" value={normHex(value)} onChange={(e) => onChange(e.target.value)} />
          </label>
        </div>
      )}
    </div>
  );
}

function normHex(h: string): string {
  if (/^#[0-9a-f]{6}$/i.test(h)) return h;
  if (/^#[0-9a-f]{3}$/i.test(h)) return "#" + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
  return "#ffffff";
}

export function SearchInput({ value, onChange, placeholder, autoFocus, className }: { value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean; className?: string }) {
  const t = useT();
  return (
    <div className={"nv-search" + (className ? " " + className : "")}>
      <Icon name="search" size={14} />
      <input
        value={value}
        autoFocus={autoFocus}
        placeholder={placeholder ?? t("common.search")}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.stopPropagation();
            onChange("");
          }
        }}
        spellCheck={false}
      />
      {value && (
        <button type="button" className="nv-search-clear" onClick={() => onChange("")} aria-label={t("common.clear")}>
          <Icon name="x" size={12} />
        </button>
      )}
    </div>
  );
}

/** text input that commits on Enter / blur (Esc reverts) */
export function TextField({ value, onCommit, placeholder, className, autoFocus, mono, disabled, selectOnFocus }: { value: string; onCommit: (v: string) => void; placeholder?: string; className?: string; autoFocus?: boolean; mono?: boolean; disabled?: boolean; selectOnFocus?: boolean }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      className={"nv-input" + (mono ? " is-mono" : "") + (className ? " " + className : "")}
      value={text}
      placeholder={placeholder}
      autoFocus={autoFocus}
      disabled={disabled}
      spellCheck={false}
      onFocus={(e) => selectOnFocus && e.target.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onCommit(text)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setText(value);
          setTimeout(() => (e.target as HTMLInputElement).blur());
        }
      }}
    />
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="nv-kbd">{children}</kbd>;
}

export function Badge({ children, tone = "default", tip }: { children: ReactNode; tone?: "default" | "ok" | "warn" | "danger" | "accent"; tip?: string }) {
  return (
    <span className={"nv-badge nv-badge-" + tone} data-tip={tip}>
      {children}
    </span>
  );
}
