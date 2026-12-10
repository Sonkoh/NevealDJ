import type { ReactNode } from "react";
import { Icon } from "./icons.tsx";

export interface TabDef<T extends string> {
  id: T;
  label: string;
  icon?: string;
  badge?: ReactNode;
}

export function Tabs<T extends string>({ tabs, value, onChange, className, right }: { tabs: TabDef<T>[]; value: T; onChange: (id: T) => void; className?: string; right?: ReactNode }) {
  return (
    <div className={"nv-tabs" + (className ? " " + className : "")} role="tablist">
      {tabs.map((tb) => (
        <button
          key={tb.id}
          type="button"
          role="tab"
          aria-selected={tb.id === value}
          className={"nv-tab" + (tb.id === value ? " is-active" : "")}
          onClick={() => onChange(tb.id)}
        >
          {tb.icon && <Icon name={tb.icon} size={14} />}
          <span>{tb.label}</span>
          {tb.badge != null && <span className="nv-tab-badge">{tb.badge}</span>}
        </button>
      ))}
      {right && <div className="nv-tabs-right">{right}</div>}
    </div>
  );
}
