/**
 * Advice for the operator: compares what the show has been doing (since it began) and what the music does with
 * the manual controls. Rejected advice needs stronger reasons to come back.
 */
import type { Analyzer } from "./analyzer.ts";
import type { Director } from "./director.ts";
import type { AutoParams, Knob, Suggestion, SuggestionId } from "./types.ts";

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const r2 = (x: number): number => Math.round(clamp01(x) * 20) / 20;
const pct = (x: number): number => Math.round(x * 100);

export class Advisor {
  active: Suggestion[] = [];
  /** seconds each condition has held (negative = resting after being answered) */
  private held = new Map<SuggestionId, number>();
  private patience = new Map<SuggestionId, number>();
  private music = 0.5; private robotic = 0.5; private vocal = 0; private rhythmic = 0.5; private conf = 0.5;
  private clip = 0;
  private varietyLow = 0;

  reset(): void {
    this.active = [];
    this.held.clear();
  }

  answer(id: SuggestionId, accepted: boolean): void {
    this.active = this.active.filter((s) => s.id !== id);
    this.held.set(id, accepted ? -120 : -240);
    this.patience.set(id, (this.patience.get(id) ?? 1) * (accepted ? 0.9 : 1.8));
  }

  /** about once per second */
  tick(dt: number, d: Director, a: Analyzer): void {
    const p = d.params;
    const live = d.signalLost < 2;
    if (live) {
      const k = Math.min(1, dt / 25);
      this.music += (d.music - this.music) * k;
      this.robotic += (d.ear[3] - this.robotic) * k;
      this.rhythmic += (d.ear[4] - this.rhythmic) * k;
      this.vocal += (d.ear[6] - this.vocal) * Math.min(1, dt / 10);
      this.conf += (a.confidence - this.conf) * k;
    }
    this.clip += ((a.clip > 0.5 ? 1 : 0) - this.clip) * Math.min(1, dt / 4);
    this.varietyLow = d.rep.variety() < 0.35 && d.rep.recent.length >= 5 ? 1 : 0;
    const min = d.elapsed / 60;
    const set = (k: Knob, v: number): Partial<AutoParams> => ({ [k]: r2(v) });
    const S = (id: SuggestionId, cond: boolean, need: number, level: Suggestion["level"], make: () => Omit<Suggestion, "id" | "level">): void => {
      const h = this.held.get(id) ?? 0;
      if (h < 0) { this.held.set(id, Math.min(0, h + dt)); return; }
      const on = this.active.findIndex((s) => s.id === id);
      if (!cond) {
        this.held.set(id, Math.max(0, h - dt * 2));
        if (on >= 0 && h < 1) this.active.splice(on, 1);
        return;
      }
      const lim = need * (this.patience.get(id) ?? 1);
      this.held.set(id, Math.min(lim + 6, h + dt));
      if (h + dt >= lim && on < 0 && this.active.length < 4) this.active.push({ id, level, ...make() });
    };

    S("noSignal", d.signalLost > 5, 1, "alert", () => ({ args: {} }));
    S("clipping", live && this.clip > 0.4, 3, "alert", () => ({ args: {} }));
    if (!live) return;
    S("fatigue", d.fatigue > 0.72, 6, "alert", () => ({ args: { fatigue: pct(d.fatigue) }, change: { ...set("intensity", p.intensity - 0.15), ...set("darkness", p.darkness + 0.15) } }));
    S("flat", min > 1.5 && d.contrast < 0.25 && d.dark < 0.35 && p.sync > 0.3 && this.rhythmic > 0.45, 40, "advice", () => ({ args: { dark: pct(d.dark) }, change: { ...set("darkness", p.darkness + 0.2), ...set("contrast", p.contrast + 0.15) } }));
    S("tooDark", d.section === "drop" && d.energy > 0.55 && d.dark > 0.72, 15, "advice", () => ({ args: { dark: pct(d.dark) }, change: set("darkness", p.darkness - 0.2) }));
    S("moreIntensity", this.music > 0.72 && p.intensity < 0.5 && d.fatigue < 0.5, 30, "advice", () => ({ args: { music: pct(this.music), now: pct(p.intensity) }, change: set("intensity", p.intensity + 0.2) }));
    S("lessIntensity", this.music < 0.32 && p.intensity > 0.75, 60, "advice", () => ({ args: { music: pct(this.music), now: pct(p.intensity) }, change: set("intensity", p.intensity - 0.2) }));
    S("momentPeak", this.music > 0.75 && (d.moment === "warmup" || d.moment === "release") && d.drops >= 2, 45, "advice", () => ({ args: { drops: d.drops }, change: { moment: "peak" } }));
    S("momentRelease", d.moment === "peak" && (this.music < 0.35 || (d.fatigue > 0.55 && d.drops >= 5)), 60, "advice", () => ({ args: { drops: d.drops }, change: { moment: "release" } }));
    S("closing", p.moment !== "auto" && p.moment !== "closing" && min > p.duration * 0.93, 5, "info", () => ({ args: { left: Math.max(0, Math.round(p.duration - min)) }, change: { moment: "closing" } }));
    S("inhumanUp", this.robotic > 0.7 && this.rhythmic > 0.6 && p.inhuman < 0.5, 45, "advice", () => ({ args: { robotic: pct(this.robotic) }, change: set("inhuman", p.inhuman + 0.25) }));
    S("inhumanDown", this.robotic < 0.3 && this.vocal > 0.5 && p.inhuman > 0.65, 45, "advice", () => ({ args: { robotic: pct(this.robotic) }, change: set("inhuman", p.inhuman - 0.25) }));
    S("newColors", p.colorVar > 0.3 && p.colorVar <= 0.7 && d.paletteTime > 720, 1, "advice", () => ({ args: { min: Math.round(d.paletteTime / 60) }, change: { palette: d.paletteName === "neon" ? "sunset" : d.paletteName === "blood" ? "ultraviolet" : "neon" } }));
    S("vocals", this.vocal > 0.65 && p.strobe > 0.4, 15, "advice", () => ({ args: {}, change: set("strobe", p.strobe - 0.25) }));
    S("focusStage", this.vocal > 0.65 && p.focus > 0.65 && d.section !== "drop", 15, "advice", () => ({ args: {}, change: set("focus", p.focus - 0.3) }));
    S("focusCrowd", d.drops >= 2 && d.elapsed - d.lastDrop < 60 && this.vocal < 0.35 && p.focus < 0.35 && this.music > 0.6, 10, "advice", () => ({ args: { drops: d.drops }, change: set("focus", p.focus + 0.3) }));
    S("looseTempo", this.conf < 0.2 && p.sync > 0.6 && this.rhythmic < 0.4, 40, "advice", () => ({ args: { conf: pct(this.conf) }, change: set("sync", p.sync - 0.35) }));
    S("tightSync", this.conf > 0.75 && this.robotic > 0.7 && p.sync < 0.5 && p.type !== "wedding" && p.type !== "lounge", 45, "advice", () => ({ args: { bpm: Math.round(a.bpm) }, change: set("sync", p.sync + 0.3) }));
    S("repeatDown", this.varietyLow > 0 && p.repeat > 0.5 && min > 6, 20, "advice", () => ({ args: { variety: pct(d.rep.variety()) }, change: set("repeat", p.repeat - 0.25) }));
    S("repeatUp", d.taste.samples >= 4 && d.rep.scenes.some((s) => s.pinned) && p.repeat < 0.2, 30, "info", () => ({ args: {}, change: set("repeat", p.repeat + 0.25) }));
    S("roomUp", d.moment === "closing" && p.ambient < 0.4, 20, "advice", () => ({ args: { now: pct(p.ambient) }, change: set("ambient", p.ambient + 0.3) }));
    S("slower", this.music < 0.4 && p.speed > 0.65 && this.rhythmic < 0.4, 45, "advice", () => ({ args: {}, change: set("speed", p.speed - 0.25) }));
  }
}
