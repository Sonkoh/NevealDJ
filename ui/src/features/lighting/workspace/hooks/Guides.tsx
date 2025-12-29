import { useLightingContext } from "../../context/LightingContext";
import { useWorkspaceViewContext } from "../../context/WorkspaceViewContext";
import type { CSSProperties } from "react";

export default function Guides() {
    const { alignmentGuides } = useLightingContext();
    const { pan, zoom } = useWorkspaceViewContext();
    const hasGuides =
        alignmentGuides.x.length > 0 ||
        alignmentGuides.y.length > 0 ||
        alignmentGuides.diagonals.length > 0;
    if (!hasGuides) return null;

    const style: CSSProperties = {
        position: "absolute",
        inset: 0,
        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        transformOrigin: "0 0",
        pointerEvents: "none",
    };

    return (
        <div style={style}>
            {alignmentGuides.x.map((x) => (
                <div
                    key={`guide-x-${x}`}
                    className="absolute top-[-200%] bottom-[-200%] border-l border-amber-400/60 pointer-events-none"
                    style={{ left: `${x}%` }}
                />
            ))}
            {alignmentGuides.y.map((y) => (
                <div
                    key={`guide-y-${y}`}
                    className="absolute left-[-200%] right-[-200%] border-t border-amber-400/60 pointer-events-none"
                    style={{ top: `${y}%` }}
                />
            ))}
            {alignmentGuides.diagonals.map((line, index) => (
                <div
                    key={`guide-d-${index}`}
                    className="absolute border-t border-amber-400/60 pointer-events-none"
                    style={{
                        left: `${line.x}%`,
                        top: `${line.y}%`,
                        width: "300%",
                        transform: `translate(-50%, -50%) rotate(${line.angle}deg)`,
                    }}
                />
            ))}
        </div>
    );
}
