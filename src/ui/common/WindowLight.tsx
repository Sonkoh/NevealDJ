const GLYPH = { close: "M4 4l4 4M8 4l-4 4", min: "M3.4 6h5.2", max: "M6 3.4v5.2M3.4 6h5.2" };

/** round window control (close / minimize / zoom) */
export function WindowLight({ kind, label, onClick }: { kind: keyof typeof GLYPH; label: string; onClick: () => void }) {
  return (
    <button type="button" className={"nv-light nv-light-" + kind} aria-label={label} onClick={onClick}>
      <svg viewBox="0 0 12 12" aria-hidden="true">
        <path d={GLYPH[kind]} />
      </svg>
    </button>
  );
}
