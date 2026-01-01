import Device from "./Device";
import { DEFAULT_TRUSS_WIDTH_PX } from "../constants";

class Scenary extends Device {
    public static readonly ID = "SCENARY" as const;
    public static readonly LABEL = "Scenary" as const;
    public static readonly device = false as const;
    public static readonly icon = (<svg xmlns="http://www.w3.org/2000/svg" version="1.0" height={20} viewBox="0 0 497.000000 169.000000" preserveAspectRatio="xMidYMid meet">

        <g transform="translate(0.000000,169.000000) scale(0.100000,-0.100000)" fill="#000000" stroke="none">
        </g>
    </svg>)

    public resizable: boolean = true

    render(t?: (key: string, fallback?: string) => string) {
        const translate = t ?? ((key: string, fallback?: string) => fallback ?? key);
        const width =
            typeof this.width === "number" && Number.isFinite(this.width)
                ? this.width
                : DEFAULT_TRUSS_WIDTH_PX;
        const heightRaw = Number(this.height);
        const height = Number.isFinite(heightRaw)
            ? heightRaw
            : Math.max(40, Math.round(width * 0.3));
        const offset = Math.min(height, Math.floor(width / 2));
        const gradientId = `scenary-gradient-${String(this.id).replace(/[^a-zA-Z0-9_-]/g, "") || "default"}`;
        const points = `${offset},0 ${width - offset},0 ${width},${height} 0,${height}`;
        const rotation =
            typeof this.rotation === "number" && Number.isFinite(this.rotation)
                ? this.rotation
                : 0;
        return (
            <div
                key={this.id}
                data-device-id={this.id}
                data-device-kind="truss"
                className="absolute cursor-grab active:cursor-grabbing"
                style={{
                    left: `${this.position?.x ?? 0}px`,
                    top: `${this.position?.y ?? 0}px`,
                    transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                    width: `${width}px`,
                    height: `${height}px`,
                }}
            >
                <div className="relative h-full w-full">
                    <svg
                        width={width}
                        height={height}
                        viewBox={`0 0 ${width} ${height}`}
                        className="block"
                        preserveAspectRatio="none"
                    >
                        <defs>
                            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#3a4048" />
                                <stop offset="100%" stopColor="#23272e" />
                            </linearGradient>
                        </defs>
                        <polygon
                            points={points}
                            fill={`url(#${gradientId})`}
                            stroke="#58647b"
                            strokeWidth="2"
                        />
                    </svg>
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
}

export default Scenary;
