import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon } from "./icons.tsx";

export type ButtonVariant = "default" | "primary" | "ghost" | "danger" | "subtle";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> {
  variant?: ButtonVariant;
  size?: "sm" | "md";
  icon?: string;
  active?: boolean;
  /** tooltip text (shown by TooltipHost) */
  tip?: string;
  children?: ReactNode;
}

export function Button({ variant = "default", size = "md", icon, active, tip, className, children, type, ...rest }: ButtonProps) {
  const cls = ["nv-btn", "nv-btn-" + variant, size === "sm" ? "nv-btn-sm" : "", active ? "is-active" : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <button type={type ?? "button"} className={cls} data-tip={tip} {...rest}>
      {icon && <Icon name={icon} size={size === "sm" ? 13 : 15} />}
      {children != null && children !== false && <span className="nv-btn-label">{children}</span>}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> {
  icon: string;
  tip?: string;
  active?: boolean;
  size?: number;
  variant?: "ghost" | "default" | "danger";
}

export function IconButton({ icon, tip, active, size = 15, variant = "ghost", className, type, ...rest }: IconButtonProps) {
  const cls = ["nv-iconbtn", "nv-iconbtn-" + variant, active ? "is-active" : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <button type={type ?? "button"} className={cls} data-tip={tip} aria-label={tip} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  );
}

/** horizontal group of buttons rendered as one segmented control */
export function ButtonGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={"nv-btngroup" + (className ? " " + className : "")}>{children}</div>;
}

/** segmented single choice */
export function Segmented<T extends string | number>({ value, options, onChange, size = "sm" }: { value: T; options: { value: T; label?: string; icon?: string; tip?: string }[]; onChange: (v: T) => void; size?: "sm" | "md" }) {
  return (
    <div className={"nv-seg" + (size === "md" ? " nv-seg-md" : "")} role="radiogroup">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={"nv-seg-item" + (o.value === value ? " is-active" : "")}
          data-tip={o.tip}
          onClick={() => onChange(o.value)}
        >
          {o.icon && <Icon name={o.icon} size={13} />}
          {o.label && <span>{o.label}</span>}
        </button>
      ))}
    </div>
  );
}
