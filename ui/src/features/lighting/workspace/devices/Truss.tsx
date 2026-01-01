import Device from "./Device";
import { DEFAULT_TRUSS_WIDTH_PX } from "../constants";

class Truss extends Device {
    public static readonly ID = "TRUSS" as const;
    public static readonly LABEL = "Truss" as const;
    public static readonly device = false as const;
    public static readonly icon = (<svg
        viewBox="0 0 32 32"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="rounded"
    >
        <rect x="4" y="4" width="24" height="24" rx="2" />
        <line x1="4" y1="4" x2="28" y2="28" />
        <line x1="28" y1="4" x2="4" y2="28" />
    </svg>)

    public resizable: boolean = true

    render(t?: (key: string, fallback?: string) => string) {
        const translate = t ?? ((key: string, fallback?: string) => fallback ?? key);
        const width =
            typeof this.width === "number" && Number.isFinite(this.width)
                ? this.width
                : DEFAULT_TRUSS_WIDTH_PX;
        const rotation =
            typeof this.rotation === "number" && Number.isFinite(this.rotation)
                ? this.rotation
                : 0;
        return (
            <div
                key={this.id}
                data-device-id={this.id}
                data-device-kind="decoration"
                className="absolute cursor-grab active:cursor-grabbing"
                style={{
                    left: `${this.position?.x ?? 0}px`,
                    top: `${this.position?.y ?? 0}px`,
                    transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                    width: `${width}px`,
                    height: 24,
                }}
            >
                <div className="relative h-full w-full">
                    <div
                        className={`relative h-full w-full rounded overflow-hidden border-[#58647b] border-solid ${this.selected ? "shadow-[0_0_12px_rgba(255,255,255,0.3)]" : "shadow-[0_6px_16px_rgba(0,0,0,0.45)]"}`}
                        style={{ borderWidth: "5px 0" }}
                    >
                        <div
                            className="absolute inset-0 opacity-80"
                            style={{
                                backgroundImage: "url('./truss-in.png')",
                                backgroundRepeat: "repeat-x",
                                backgroundPosition: "left",
                                backgroundSize: "auto 100%",
                            }}
                        />
                    </div>
                    {this.selected && !this.multiSelected && this.resizable ? (
                        <>
                            <div
                                data-resize-edge="left"
                                className="absolute top-1/2 -left-2 -translate-y-1/2 h-4 w-4 rounded-full bg-amber-400 border border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.7)] cursor-ew-resize"
                            />
                            <div
                                data-resize-edge="right"
                                className="absolute top-1/2 -right-2 -translate-y-1/2 h-4 w-4 rounded-full bg-amber-400 border border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.7)] cursor-ew-resize"
                            />
                        </>
                    ) : null}
                    {this.selected && !this.multiSelected && this.rotable ? (
                        <div
                            data-rotate-handle
                            className="absolute -top-5 left-1/2 -translate-x-1/2 h-4 w-4 rounded-full bg-blue-400 border border-blue-200 shadow-[0_0_8px_rgba(59,130,246,0.7)] cursor-grab active:cursor-grabbing"
                            title={translate("lighting.handle.rotate", "Rotate")}
                        />
                    ) : null}
                </div>
            </div>
        );
    }
    // static render(item: Device) {
    //     const rotation = item.rotation ?? 0;
    //     const handleTrussPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    //         handleStagePointerDown(event, item);
    //         if (event.button === 2) {
    //             rightClickState.current = { id: item.id, startX: event.clientX, startY: event.clientY };
    //         }
    //     };
    //     const handleTrussPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    //         if (event.button !== 2) return;
    //         event.preventDefault();
    //         const state = rightClickState.current;
    //         rightClickState.current = null;
    //         if (!state || state.id !== item.id) return;
    //         const dx = Math.abs(event.clientX - state.startX);
    //         const dy = Math.abs(event.clientY - state.startY);
    //         const moved = Math.max(dx, dy) > 2;
    //         if (moved) return;
    //         openContextMenuAt(event.clientX, event.clientY, item.id);
    //     };
    //     return (
    //         <div
    //             key={item.id}
    //             className="absolute"
    //             data-truss-id={item.id}
    //             ref={(el) => {
    //                 itemRefs.current[item.id] = el;
    //             }}
    //             style={{
    //                 left: `${item.position?.x ?? 0}%`,
    //                 top: `${item.position?.y ?? 0}%`,
    //                 transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
    //                 width: `${item.width ?? 72}%`,
    //                 height: item.height ?? TRUSS_HEIGHT,
    //             }}
    //             onPointerDown={handleTrussPointerDown}
    //             onPointerUp={handleTrussPointerUp}
    //         >
    //             <div className="relative h-full w-full rounded shadow-[0_8px_18px_rgba(0,0,0,0.55)] overflow-hidden border-[#58647b] border-solid" style={{ borderWidth: "5px 0" }}>
    //                 <div
    //                     className="absolute inset-0"
    //                     style={{
    //                         background:
    //                             "linear-gradient(180deg, rgba(15,23,42,0.7) 0%, rgba(10,17,28,0.85) 100%)",
    //                     }}
    //                 />
    //                 <div
    //                     className="absolute inset-0 opacity-90"
    //                     style={{
    //                         backgroundImage: "url('./truss-in.png')",
    //                         backgroundRepeat: "repeat-x",
    //                         backgroundPosition: "left",
    //                         backgroundSize: "auto 100%",
    //                     }}
    //                 />
    //                 <div className="absolute inset-0 flex items-center justify-between px-3 text-[10px] uppercase tracking-widest text-gray-100/90 pointer-events-none" />
    //                 {selectedIds.includes(item.id) ?
    //                     <>
    //                         <div className="absolute inset-0 pointer-events-none">
    //                             <div className="absolute inset-1 border border-amber-300/40 rounded" />
    //                         </div>
    //                         <button
    //                             className="absolute top-1/2 -left-2 -translate-y-1/2 h-4 w-4 rounded-full bg-amber-400 border border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.7)] cursor-ew-resize"
    //                             style={{ pointerEvents: "auto" }}
    //                             onPointerDown={(e) => {
    //                                 e.stopPropagation();
    //                                 startResize(item, e.clientX, e.clientY, "left");
    //                             }}
    //                             title="Arrastra para cambiar largo (lado izquierdo)"
    //                         />
    //                         <button
    //                             className="absolute top-1/2 -right-2 -translate-y-1/2 h-4 w-4 rounded-full bg-amber-400 border border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.7)] cursor-ew-resize"
    //                             style={{ pointerEvents: "auto" }}
    //                             onPointerDown={(e) => {
    //                                 e.stopPropagation();
    //                                 startResize(item, e.clientX, e.clientY, "right");
    //                             }}
    //                             title="Arrastra para cambiar largo (lado derecho)"
    //                         />
    //                     </>
    //                     : null}
    //             </div>
    //         </div>
    //     );
    // }
}

export default Truss;
