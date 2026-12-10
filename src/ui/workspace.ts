/**
 * App layout: TopBar / [left][PERSISTENT 3D VIEWPORT][right] / [bottom].
 * The 3D viewport (single WebGL context) never unmounts; each workspace only provides the panels
 * around it. A workspace may hide the viewport (e.g. Patch table) with `hideViewport`.
 */
import type { FC } from "react";

export interface WorkspaceDef {
  left?: FC;
  right?: FC;
  bottom?: FC;
  /** initial sizes in px */
  leftWidth?: number;
  rightWidth?: number;
  bottomHeight?: number;
  /** replace the viewport by this full-size component (viewport stays mounted but hidden) */
  main?: FC;
  hideViewport?: boolean;
  /** overlay rendered on top of the viewport (toolbars) */
  viewportOverlay?: FC;
}
