const GLYPH = { close: "M1 1l8 8M9 1l-8 8", min: "M1 5h8", max: "M1.5 1.5h7v7h-7z" };

/** window control (minimize / maximize / close), at the right end of the bar as in Windows */
export function WindowButton({ kind, label, onClick }: { kind: keyof typeof GLYPH; label: string; onClick: () => void }) {
  return (
    <button type="button" className={"nv-winbtn is-" + kind} aria-label={label} onClick={onClick}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d={GLYPH[kind]} /></svg>
    </button>
  );
}
