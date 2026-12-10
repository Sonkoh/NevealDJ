/**
 * Programmer command line + keyboard shortcuts.
 *   "1 thru 10 + 15 - 3"   select       "1 thru 4 at 50"   select + intensity
 *   "at 75" / "full"        intensity    "g 2"              select group 2
 *   "store 5" / "cue 5"     record cue   "clear"            clear programmer
 * Keys (when not typing and the 3D viewport does not have focus): digits/./+/-/t build the command,
 * Enter executes, Esc clears it; H highlight, C clear (double C = clear all), Ctrl+G record group,
 * arrows = previous / next fixture.
 */
import { A } from "../../core/attributes.ts";
import { useApp } from "../../app/store.ts";
import { useProgrammer } from "../../app/programmer.ts";
import { parseFidExpression, selectFixtures, selectGroup, selectNext, selectPrev, selectNone } from "../../app/selection.ts";
import { recordCue, recordGroup } from "../../app/cues.ts";
import { useProgUi } from "./uiState.ts";

export function runCommand(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  if (!s) return true;
  const prog = useProgrammer.getState();
  if (s === "clear" || s === "c") { prog.clear(); return true; }
  if (s === "full" || s === "ff") { prog.setAttr(A.Dimmer, 1); return true; }
  let m = /^(?:g|group|grupo)\s*(\d+)$/.exec(s);
  if (m) {
    const g = useApp.getState().show.groups[Number(m[1]) - 1];
    if (!g) return false;
    selectGroup(g.id);
    return true;
  }
  m = /^(?:store|cue|record|grabar|rec)\s*([\d.]+)?$/.exec(s);
  if (m) return !!recordCue({ number: m[1] ? Number(m[1]) : undefined, mode: "merge" });
  let sel = s, level: number | null = null;
  m = /^(.*?)\s*(?:at|@|en)\s*([\d.]+|full)$/.exec(s);
  if (m) {
    sel = m[1];
    level = m[2] === "full" ? 100 : Number(m[2]);
    if (!Number.isFinite(level)) return false;
  } else if (/\bfull$/.test(s)) {
    sel = s.replace(/\s*full$/, "");
    level = 100;
  }
  if (sel) {
    const ids = parseFidExpression(sel);
    if (!ids) return false;
    selectFixtures(ids);
  }
  if (level !== null) prog.setAttr(A.Dimmer, Math.max(0, Math.min(100, level)) / 100);
  return true;
}

export function executeCmd(): void {
  const cmd = useProgUi.getState().cmd;
  const ok = runCommand(cmd);
  useProgUi.setState({ cmd: ok ? "" : cmd, cmdError: !ok });
  if (!ok) setTimeout(() => useProgUi.setState({ cmdError: false }), 900);
}

function isTyping(el: EventTarget | null): boolean {
  const e = el as HTMLElement | null;
  if (!e || !e.tagName) return false;
  const tag = e.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !["checkbox", "radio", "range", "button", "color"].includes((e as HTMLInputElement).type);
  return e.isContentEditable;
}

let lastC = 0;

function onKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || isTyping(e.target)) return;
  const ae = document.activeElement;
  if (ae && ae.tagName === "CANVAS") return; // 3D viewport has focus: camera keys
  const ui = useProgUi.getState();
  const prog = useProgrammer.getState();
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key;

  if (ctrl && (k === "g" || k === "G")) {
    e.preventDefault();
    recordGroup();
    return;
  }
  if (ctrl || e.altKey) return;

  if (/^[0-9]$/.test(k) || (ui.cmd && (k === "." || k === "+" || k === "-" || k === " "))) {
    e.preventDefault();
    e.stopPropagation();
    useProgUi.setState({ cmd: ui.cmd + k, cmdError: false });
    return;
  }
  if (ui.cmd) {
    if (k === "t" || k === "T") { e.preventDefault(); useProgUi.setState({ cmd: ui.cmd.trimEnd() + " thru " }); return; }
    if (k === "a" || k === "A" || k === "@") { e.preventDefault(); useProgUi.setState({ cmd: ui.cmd.trimEnd() + " at " }); return; }
    if (k === "Backspace") { e.preventDefault(); useProgUi.setState({ cmd: ui.cmd.slice(0, -1) }); return; }
    if (k === "Enter") { e.preventDefault(); executeCmd(); return; }
    if (k === "Escape") { e.preventDefault(); e.stopPropagation(); useProgUi.setState({ cmd: "" }); return; }
  }
  switch (k) {
    case "h":
    case "H":
      e.preventDefault();
      prog.setHighlight(!prog.highlight);
      return;
    case "c":
    case "C": {
      e.preventDefault();
      const now = performance.now();
      if (now - lastC < 450) {
        prog.clear();
        selectNone();
        prog.setHighlight(false);
        lastC = 0;
      } else {
        lastC = now;
        if (useApp.getState().selection.fixtures.length) selectNone();
        else prog.clear();
      }
      return;
    }
    case "ArrowRight":
    case "ArrowDown":
      e.preventDefault();
      selectNext();
      return;
    case "ArrowLeft":
    case "ArrowUp":
      e.preventDefault();
      selectPrev();
      return;
  }
}

let refs = 0;
/** register the program keyboard handler while any program panel is mounted (ref-counted) */
export function acquireProgramKeys(): () => void {
  if (refs++ === 0) window.addEventListener("keydown", onKey, true);
  return () => {
    if (--refs === 0) {
      window.removeEventListener("keydown", onKey, true);
      useProgUi.setState({ cmd: "" });
      if (useProgrammer.getState().aim) useProgrammer.getState().setAim(false);
    }
  };
}
