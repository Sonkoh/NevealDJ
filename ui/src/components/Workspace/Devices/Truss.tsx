import Device from "./Device";

class Truss extends Device {
    public static readonly ID = "TRUSS" as const;
    public static readonly LABEL = "Truss" as const;
    public static readonly device = false as const;
    public static readonly icon = (<svg
        viewBox="0 0 32 32"
        width="16"
        height="16"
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

    // constructor() {
//         width: paletteItem.kind === "TRUSS" ? widthPercent : undefined,
//         height: paletteItem.kind === "TRUSS" ? TRUSS_HEIGHT : undefined,
//         rotation: paletteItem.kind === "TRUSS" ? DEFAULT_ROTATION : undefined,
    // }

    render() {
            return (
            <div
                key={item.id}
                className="absolute"
                data-truss-id={item.id}
                ref={(el) => {
                    itemRefs.current[item.id] = el;
                }}
                style={{
                    left: `${item.x}%`,
                    top: `${item.y}%`,
                    transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                    width: `${item.width ?? 72}%`,
                    height: item.height ?? TRUSS_HEIGHT,
                }}
                onPointerDown={handleTrussPointerDown}
                onPointerUp={handleTrussPointerUp}
            >
                <div className="relative h-full w-full rounded shadow-[0_8px_18px_rgba(0,0,0,0.55)] overflow-hidden border-[#58647b] border-solid" style={{ borderWidth: "5px 0" }}>
                    <div
                        className="absolute inset-0"
                        style={{
                            background:
                                "linear-gradient(180deg, rgba(15,23,42,0.7) 0%, rgba(10,17,28,0.85) 100%)",
                        }}
                    />
                    <div
                        className="absolute inset-0 opacity-90"
                        style={{
                            backgroundImage: "url('./truss-in.png')",
                            backgroundRepeat: "repeat-x",
                            backgroundPosition: "left",
                            backgroundSize: "auto 100%",
                        }}
                    />
                    <div className="absolute inset-0 flex items-center justify-between px-3 text-[10px] uppercase tracking-widest text-gray-100/90 pointer-events-none" />
                    {selectedIds.includes(item.id) ?
                        <>
                            <div className="absolute inset-0 pointer-events-none">
                                <div className="absolute inset-1 border border-amber-300/40 rounded" />
                            </div>
                            <button
                                className="absolute top-1/2 -left-2 -translate-y-1/2 h-4 w-4 rounded-full bg-amber-400 border border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.7)] cursor-ew-resize"
                                style={{ pointerEvents: "auto" }}
                                onPointerDown={(e) => {
                                    e.stopPropagation();
                                    startResize(item, e.clientX, e.clientY, "left");
                                }}
                                title="Arrastra para cambiar largo (lado izquierdo)"
                            />
                            <button
                                className="absolute top-1/2 -right-2 -translate-y-1/2 h-4 w-4 rounded-full bg-amber-400 border border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.7)] cursor-ew-resize"
                                style={{ pointerEvents: "auto" }}
                                onPointerDown={(e) => {
                                    e.stopPropagation();
                                    startResize(item, e.clientX, e.clientY, "right");
                                }}
                                title="Arrastra para cambiar largo (lado derecho)"
                            />
                        </>
                        : null}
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
    //                 left: `${item.x}%`,
    //                 top: `${item.y}%`,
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