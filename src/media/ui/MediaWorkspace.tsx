/** Media workspace: library (left) · persistent 3D viewport · selected screen (right) · outputs & pixel maps (bottom). */
import "../../i18n/media.ts";
import "./media.css";
import type { WorkspaceDef } from "../../ui/workspace.ts";
import { LibraryPanel } from "./LibraryPanel.tsx";
import { ScreenPanel } from "./ScreenPanel.tsx";
import { BottomPanel } from "./BottomPanel.tsx";

export const MediaWorkspace: WorkspaceDef = {
  left: LibraryPanel,
  right: ScreenPanel,
  bottom: BottomPanel,
  leftWidth: 300,
  rightWidth: 360,
  bottomHeight: 300,
};

export default MediaWorkspace;
