import { useState, type ReactNode } from "react";
import { Icon } from "./icons.tsx";
import { IconButton } from "./Button.tsx";
import { useT } from "../../i18n/index.ts";

export interface PanelProps {
  title: ReactNode;
  icon?: string;
  /** buttons rendered in the header (right side) */
  actions?: ReactNode;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  /** persistent collapse key in localStorage */
  storageKey?: string;
  /** fill the available height (flex: 1) with a scrolling body */
  fill?: boolean;
  /** body without padding */
  flush?: boolean;
  /** show a "pop out to floating window" button calling this */
  onPopOut?: () => void;
  className?: string;
  children?: ReactNode;
}

function readCollapsed(key: string | undefined, def: boolean): boolean {
  if (!key) return def;
  const v = globalThis.localStorage?.getItem("neveal.panel." + key);
  return v == null ? def : v === "1";
}

export function Panel({ title, icon, actions, collapsible, defaultCollapsed = false, storageKey, fill, flush, onPopOut, className, children }: PanelProps) {
  const t = useT();
  const [collapsed, setCollapsed] = useState(() => readCollapsed(storageKey, defaultCollapsed));
  const toggle = () => {
    const n = !collapsed;
    setCollapsed(n);
    if (storageKey) globalThis.localStorage?.setItem("neveal.panel." + storageKey, n ? "1" : "0");
  };
  const cls = ["nv-panel", fill && !collapsed ? "nv-panel-fill" : "", collapsed ? "is-collapsed" : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <section className={cls}>
      <header className="nv-panel-head" onDoubleClick={collapsible ? toggle : undefined}>
        {collapsible && (
          <button type="button" className="nv-panel-caret" onClick={toggle} aria-label={t("common.toggle")}>
            <Icon name={collapsed ? "chevronRight" : "chevronDown"} size={13} />
          </button>
        )}
        {icon && <Icon name={icon} size={14} className="nv-panel-icon" />}
        <h3 className="nv-panel-title">{title}</h3>
        <div className="nv-panel-actions" onDoubleClick={(e) => e.stopPropagation()}>
          {actions}
          {onPopOut && <IconButton icon="popout" tip={t("common.popOut")} onClick={onPopOut} size={13} />}
        </div>
      </header>
      {!collapsed && <div className={"nv-panel-body" + (flush ? " is-flush" : "")}>{children}</div>}
    </section>
  );
}

/** labelled row used in inspectors / forms */
export function Field({ label, children, hint, className, wide }: { label: ReactNode; children: ReactNode; hint?: ReactNode; className?: string; wide?: boolean }) {
  return (
    <div className={"nv-field" + (wide ? " nv-field-wide" : "") + (className ? " " + className : "")}>
      <label className="nv-field-label">{label}</label>
      <div className="nv-field-ctl">{children}</div>
      {hint && <div className="nv-field-hint">{hint}</div>}
    </div>
  );
}

export function Empty({ icon = "info", title, children }: { icon?: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="nv-empty">
      <Icon name={icon} size={26} strokeWidth={1.3} />
      <div className="nv-empty-title">{title}</div>
      {children && <div className="nv-empty-body">{children}</div>}
    </div>
  );
}
