import { useEffect, useRef, type ReactNode } from "react";
import { useAuto } from "../../app/autoshow.ts";
import type { AutoReport } from "../../auto/types.ts";

/** calls back with every report without re-rendering */
export function useReport(cb: (r: AutoReport) => void): void {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => {
    const r0 = useAuto.getState().report;
    if (r0) ref.current(r0);
    return useAuto.subscribe((s, p) => { if (s.report && s.report !== p.report) ref.current(s.report); });
  }, []);
}

/** read-only value driven by the program */
export function Meter({ label, tip, read, color }: { label: ReactNode; tip?: string; read: (r: AutoReport) => number; color: string }) {
  const bar = useRef<HTMLSpanElement>(null), num = useRef<HTMLSpanElement>(null);
  useReport((r) => {
    const v = Math.max(0, Math.min(1, read(r)));
    if (bar.current) bar.current.style.transform = `scaleX(${v.toFixed(3)})`;
    const txt = String(Math.round(v * 100));
    if (num.current && num.current.textContent !== txt) num.current.textContent = txt;
  });
  return (
    <div className="nv-auto-meter" data-tip={tip}>
      <span className="nv-auto-meter-label">{label}</span>
      <span className="nv-auto-meter-track"><span ref={bar} style={{ background: color }} /></span>
      <span className="nv-auto-meter-num" ref={num}>0</span>
    </div>
  );
}
