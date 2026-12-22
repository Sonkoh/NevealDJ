/** Autoshow workspace: music and what the program hears (left), manual controls (right), live show (bottom). */
import "../../i18n/autoshow.ts";
import "./auto.css";
import type { WorkspaceDef } from "../workspace.ts";
import { AudioPanel } from "./AudioPanel.tsx";
import { ManualPanel } from "./ManualPanel.tsx";
import { LiveBar } from "./LiveBar.tsx";

export const AutoWorkspace: WorkspaceDef = { left: AudioPanel, right: ManualPanel, bottom: LiveBar, leftWidth: 270, rightWidth: 320, bottomHeight: 236 };
