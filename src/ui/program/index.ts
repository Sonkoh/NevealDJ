/**
 * Program module: Program workspace (fixture sheet, groups, programmer, presets, command line) and
 * Show workspace (executors, cue list editor, cue launcher grid). Mounted by the shell around the
 * persistent 3D viewport.
 */
import "../../i18n/program.ts";
import "../../app/programmer.ts";
export { ProgramWorkspace } from "./ProgramWorkspace.tsx";
export { ShowWorkspace } from "../show/ShowWorkspace.tsx";
