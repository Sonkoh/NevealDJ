import type React from "react";
import { PALETTE } from "./constants";
import type Device from "./devices/Device";

export const handlePaletteDragStart = (device: typeof Device) => (event: React.DragEvent<HTMLButtonElement>) => {
    // Set multiple MIME types so all browsers allow the drag (Safari needs text/plain).
    event.dataTransfer.setData("application/x-stage-palette", device.ID);
    event.dataTransfer.setData("text/plain", device.ID);
    event.dataTransfer.effectAllowed = "copy";
};

export default function PaletteBar() {
    return (
        <div>
            <div className="flex gap-1 overflow-x-auto scrollbar-hide">
                {PALETTE.map((device: typeof Device) => (
                    <button
                        key={device.ID}
                        draggable
                        onDragStart={handlePaletteDragStart(device)}
                        className="size-10 border border-gray-700 text-gray-100 bg-gray-800 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-grab active:cursor-grabbing"
                        title={device.LABEL}
                    >
                        {device.icon}
                    </button>
                ))}
            </div>
        </div>
    );
}
