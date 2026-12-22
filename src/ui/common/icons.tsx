/**
 * Inline SVG icon set (24x24 viewBox, stroke based, drawn for Neveal). Usage: <Icon name="save" />.
 */
import type { CSSProperties, ReactElement } from "react";

const P: Record<string, ReactElement> = {
  file: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4" /></>,
  folder: <path d="M3 6h6l2 2h10v11H3z" />,
  save: <><path d="M5 4h11l3 3v13H5z" /><path d="M8 4v5h7V4" /><rect x="8" y="13" width="8" height="5" /></>,
  undo: <><path d="M9 8H5V4" /><path d="M5 8a8 8 0 1 1 1.6 9" /></>,
  redo: <><path d="M15 8h4V4" /><path d="M19 8a8 8 0 1 0-1.6 9" /></>,
  plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
  minus: <path d="M5 12h14" />,
  trash: <><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="1.5" /><path d="M16 8V4H4v12h4" /></>,
  eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  eyeOff: <><path d="M3 3l18 18" /><path d="M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.1 6.6C3.6 8.3 2 12 2 12s4 7 10 7c1.6 0 3-.4 4.3-1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>,
  lock: <><rect x="5" y="11" width="14" height="10" rx="1.5" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>,
  unlock: <><rect x="5" y="11" width="14" height="10" rx="1.5" /><path d="M8 11V7a4 4 0 0 1 7.5-2" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l5 5" /></>,
  x: <><path d="M6 6l12 12" /><path d="M18 6L6 18" /></>,
  check: <path d="M4 12.5l5 5L20 6.5" />,
  chevronDown: <path d="M6 9l6 6 6-6" />,
  chevronsUpDown: <path d="M7 9.5l5-5 5 5M7 14.5l5 5 5-5" />,
  chevronRight: <path d="M9 6l6 6-6 6" />,
  chevronUp: <path d="M6 15l6-6 6 6" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></>,
  cursor: <path d="M5 3l14 8-6 1.5L10 19z" />,
  move: <><path d="M12 2v20M2 12h20" /><path d="M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3" /></>,
  rotate: <><path d="M20 12a8 8 0 1 1-2.3-5.7" /><path d="M20 3v5h-5" /></>,
  scale: <><path d="M4 20L20 4" /><path d="M14 4h6v6M4 14v6h6" /></>,
  magnet: <><path d="M5 4h4v8a3 3 0 0 0 6 0V4h4v8a7 7 0 0 1-14 0z" /><path d="M5 8h4M15 8h4" /></>,
  camera: <><path d="M3 7h4l2-3h6l2 3h4v13H3z" /><circle cx="12" cy="13" r="4" /></>,
  cube: <><path d="M12 2l9 5v10l-9 5-9-5V7z" /><path d="M12 22V12M3 7l9 5 9-5" /></>,
  layers: <><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5" /></>,
  zap: <path d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  music: <><path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></>,
  power: <><path d="M12 2v10" /><path d="M6.3 6.3a8 8 0 1 0 11.4 0" /></>,
  popout: <><path d="M14 4h6v6" /><path d="M20 4l-8 8" /><path d="M18 14v6H4V6h6" /></>,
  dock: <><rect x="3" y="4" width="18" height="16" rx="1.5" /><path d="M3 9h18" /></>,
  menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
  warning: <><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18v.5" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></>,
  light: <><path d="M8 3h8l-1 6H9z" /><path d="M9 9l-4 12h14L15 9" opacity=".5" /></>,
  movinghead: <><path d="M8 21h8" /><path d="M9.5 21v-2.5h5V21" /><path d="M6 5v8.5a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V5" /><circle cx="12" cy="9.5" r="3.6" /><path d="M12 9.5h.01" /></>,
  truss: <><path d="M2 8h20M2 16h20" /><path d="M2 8v8M22 8v8M2 16l5-8 5 8 5-8 5 8" /></>,
  tower: <><path d="M8 2v20M16 2v20" /><path d="M8 4l8 4-8 4 8 4-8 4" /><path d="M6 22h12" /></>,
  screen: <><rect x="2" y="4" width="20" height="12" rx="1" /><path d="M8 20h8M12 16v4" /></>,
  deck: <><path d="M2 9l4-3h16l-4 3z" /><path d="M2 9h16v3H2zM18 12l4-3" /><path d="M3 12v8M17 12v8" /></>,
  floor: <><path d="M2 17l6-8h14l-6 8z" /><path d="M7 13h12" opacity=".5" /></>,
  wall: <><rect x="3" y="4" width="18" height="16" /><path d="M3 9h18M3 15h18M9 4v5M15 9v6M9 15v5" /></>,
  box: <><path d="M3 8l9-4 9 4v9l-9 4-9-4z" /><path d="M3 8l9 4 9-4M12 12v9" /></>,
  cylinder: <><ellipse cx="12" cy="5.5" rx="7" ry="2.5" /><path d="M5 5.5v13c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-13" /></>,
  stairs: <path d="M3 21h4v-4h4v-4h4V9h4V5h2" />,
  person: <><circle cx="12" cy="5" r="2.5" /><path d="M12 8v7M8 11h8M9 22l3-7 3 7" /></>,
  crowd: <><circle cx="7" cy="7" r="2.2" /><circle cx="17" cy="7" r="2.2" /><circle cx="12" cy="9" r="2.2" /><path d="M3 19c0-3 2-5 4-5M21 19c0-3-2-5-4-5M7 21c0-4 2.2-7 5-7s5 3 5 7" /></>,
  dj: <><path d="M3 10h18v3H3z" /><path d="M5 13v8M19 13v8" /><circle cx="8" cy="7" r="2" /><circle cx="16" cy="7" r="2" /></>,
  speaker: <><rect x="6" y="2" width="12" height="20" rx="1.5" /><circle cx="12" cy="15" r="3.5" /><circle cx="12" cy="7" r="1.6" /></>,
  alignLeft: <><path d="M4 3v18" /><rect x="7" y="6" width="12" height="4" /><rect x="7" y="14" width="7" height="4" /></>,
  alignCenter: <><path d="M12 3v18" /><rect x="5" y="6" width="14" height="4" /><rect x="8" y="14" width="8" height="4" /></>,
  alignRight: <><path d="M20 3v18" /><rect x="5" y="6" width="12" height="4" /><rect x="10" y="14" width="7" height="4" /></>,
  distribute: <><path d="M3 4v16M21 4v16" /><rect x="7" y="8" width="3" height="8" /><rect x="14" y="8" width="3" height="8" /></>,
  mirror: <><path d="M12 2v20" strokeDasharray="2 2" /><path d="M9 6L3 18h6zM15 6l6 12h-6z" /></>,
  array: <><rect x="3" y="9" width="5" height="6" /><rect x="10" y="9" width="5" height="6" opacity=".6" /><rect x="17" y="9" width="4" height="6" opacity=".35" /></>,
  hang: <><path d="M2 5h20" /><path d="M7 5v3M17 5v3" /><path d="M5 8h4l-1 5H6zM15 8h4l-1 5h-2z" /><path d="M7 13l-2 8M17 13l2 8" opacity=".5" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.7-4M4 13a8 8 0 0 0 14.7 4" /><path d="M5 3v4h4M19 21v-4h-4" /></>,
  usb: <><path d="M12 2v16" /><circle cx="12" cy="19.5" r="2" /><path d="M12 13l-5-3V7M12 11l5-3V5" /><rect x="5.5" y="5" width="3" height="2" /><circle cx="17" cy="4" r="1.2" /></>,
  network: <><rect x="9" y="2" width="6" height="5" /><rect x="2" y="17" width="6" height="5" /><rect x="16" y="17" width="6" height="5" /><path d="M12 7v5M5 17v-5h14v5" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>,
  keyboard: <><rect x="2" y="6" width="20" height="12" rx="1.5" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></>,
  play: <path d="M7 4l13 8-13 8z" />,
  pause: <><path d="M8 5v14" /><path d="M16 5v14" /></>,
  skip: <><path d="M5 5l10 7-10 7z" /><path d="M19 5v14" /></>,
  heart: <path d="M12 20S4 15 4 9.2A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 8 2.2C20 15 12 20 12 20z" />,
  stop: <rect x="6" y="6" width="12" height="12" />,
  sliders: <><path d="M6 3v18M12 3v18M18 3v18" /><rect x="4" y="13" width="4" height="3" /><rect x="10" y="6" width="4" height="3" /><rect x="16" y="15" width="4" height="3" /></>,
  monitor: <><rect x="2" y="3" width="20" height="14" rx="1.5" /><path d="M8 21h8M12 17v4" /></>,
  table: <><rect x="3" y="4" width="18" height="16" rx="1" /><path d="M3 9h18M3 14h18M9 4v16" /></>,
  map: <><rect x="3" y="3" width="18" height="18" rx="1" /><path d="M3 9h18M3 15h18M9 3v18M15 3v18" /></>,
  home: <><path d="M3 11l9-8 9 8" /><path d="M5 10v11h14V10" /></>,
  target: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></>,
  fog: <><path d="M4 9h11a3 3 0 1 0-3-3" /><path d="M2 13h16a3 3 0 1 1-3 3" /><path d="M5 18h6" /></>,
  drag: <><circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" /></>,
  windows: <><rect x="3" y="7" width="13" height="12" rx="1" /><path d="M8 7V4h13v12h-5" /></>,
  wand: <><path d="M4 20L16 8" /><path d="M15 3v3M18 4l-2 2M21 9h-3M19 13l-2-1" /></>,
  bulb: <><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z" /></>,
  more: <><circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" /></>,
  download: <><path d="M12 3v12M7 10l5 5 5-5" /><path d="M4 20h16" /></>,
  upload: <><path d="M12 15V3M7 8l5-5 5 5" /><path d="M4 20h16" /></>,
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />,
  fixture: <><circle cx="12" cy="10" r="6" /><circle cx="12" cy="10" r="2.5" /><path d="M8 20h8M12 16v4" /></>,
  pixelbar: <><rect x="2" y="9" width="20" height="6" rx="1" /><path d="M6 9v6M10 9v6M14 9v6M18 9v6" /></>,
  laser: <><rect x="2" y="14" width="7" height="6" rx="1" /><path d="M9 16l13-11M9 17l13-5M9 18l13 1" /></>,
  strobe: <><rect x="3" y="7" width="18" height="10" rx="1" /><path d="M13 8l-3 4h4l-3 4" /></>,
  blinder: <><rect x="3" y="6" width="18" height="12" rx="1" /><circle cx="8" cy="12" r="3" /><circle cx="16" cy="12" r="3" /></>,
  wash: <><circle cx="12" cy="11" r="7" /><circle cx="9.5" cy="9" r="1.2" /><circle cx="14.5" cy="9" r="1.2" /><circle cx="12" cy="13.5" r="1.2" /><circle cx="9.5" cy="13" r="1.2" /><circle cx="14.5" cy="13" r="1.2" /></>,
  par: <><path d="M5 7h14v10H5z" /><ellipse cx="19" cy="12" rx="1.5" ry="5" /><path d="M9 17v3M5 20h8" /></>,
};

export type IconName = keyof typeof P | string;

export function Icon({ name, size = 16, className, style, strokeWidth = 1.7 }: { name: IconName; size?: number; className?: string; style?: CSSProperties; strokeWidth?: number }) {
  return (
    <svg
      className={"nv-icon" + (className ? " " + className : "")}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={style}
      aria-hidden="true"
    >
      {P[name] ?? P.cube}
    </svg>
  );
}

export const ICON_NAMES = Object.keys(P);
