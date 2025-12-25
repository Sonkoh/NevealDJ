import type { PaletteItem } from "./types";

type Props = {
    palette: PaletteItem[];
    onPaletteDragStart: (item: PaletteItem) => React.DragEventHandler<HTMLButtonElement>;
    onSpawn: (item: PaletteItem) => void;
    onReset: () => void;
};

function PaletteBar({ palette, onPaletteDragStart, onSpawn, onReset }: Props) {
    return (
        <div>
            <div className="flex gap-2 overflow-x-auto scrollbar-hide">
                {palette.map((item) => (
                    <button
                        key={item.id}
                        draggable
                        onDragStart={onPaletteDragStart(item)}
                        onClick={() => onSpawn(item)}
                        className="size-10 border border-gray-700 text-gray-100 bg-gray-800 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-grab active:cursor-grabbing"
                        title={
                            item.createsDevice
                                ? "Arrastra o haz click para crear un fixture en la escena"
                                : "Arrastra o haz click para colocar estructura"
                        }
                    >
                        {item.icon}
                        {/* <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: item.color }} />
                        {item.label}
                        {item.createsDevice ? <span className="text-[10px] text-amber-300">DMX</span> : null} */}
                    </button>
                ))}
            </div>
            {/* <div className="ml-auto flex items-center gap-2 text-[11px] text-gray-400">
                <span className="hidden md:inline">Tip: arrastra un elemento y suéltalo sobre el escenario.</span>
                <button
                    onClick={onReset}
                    className="px-2 py-1 rounded border border-neutral-700 bg-neutral-800 hover:bg-neutral-700 text-gray-200"
                >
                    Reiniciar
                </button>
            </div> */}
        </div>
    );
}

export default PaletteBar;
