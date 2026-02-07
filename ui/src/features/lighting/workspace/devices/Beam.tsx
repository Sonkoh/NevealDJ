import React from "react";
import Device from "./Device";
import { clamp } from "../helpers";
import {
    PAR_LED_BEAM_HEIGHT_DEFAULT,
    PAR_LED_BEAM_HEIGHT_MAX,
    PAR_LED_BEAM_HEIGHT_MIN,
} from "../constants";
import type { ChannelT } from "./Channel";
import { Channels } from "./Channel";
import { FIXED_COLOR_WHEEL } from "../../utils/fixedColorWheel";

const COLOR_WHEEL_BANDS = FIXED_COLOR_WHEEL.map((stop, idx, all) => ({
    ...stop,
    lower: idx === 0 ? null : (all[idx - 1].value + stop.value) / 2,
    upper: idx === all.length - 1 ? null : (stop.value + all[idx + 1].value) / 2,
}));

const buildWheelOpacityExpr = (valueExpr: string, lower: number | null, upper: number | null) => {
    const edgeGain = 1000;
    if (lower === null && upper === null) return "1";
    if (lower === null) {
        return `clamp(0, (${upper} - (${valueExpr})) * ${edgeGain}, 1)`;
    }
    if (upper === null) {
        return `clamp(0, ((${valueExpr}) - ${lower}) * ${edgeGain}, 1)`;
    }
    return `calc(clamp(0, ((${valueExpr}) - ${lower}) * ${edgeGain}, 1) * clamp(0, (${upper} - (${valueExpr})) * ${edgeGain}, 1))`;
};

class BeamLight extends Device {
    public static readonly ID = "BEAM_LIGHT" as const;
    public static readonly LABEL = "Beam" as const;
    public static readonly DESCRIPTION = "lighting.deviceType.beamLight" as const;
    public static readonly SUPPORT: [ChannelT, boolean][] = [
        [Channels.Pan, true],
        [Channels.PanFine, false],
        [Channels.Tilt, true],
        [Channels.TiltFine, false],
        [Channels.PanTiltSpeed, true],
        [Channels.Dimmer, true],
        [Channels.Strobe, true],
        [Channels.Color, true],            // rueda de color fija ≈ estándar

        [Channels.Gobo, false],
        [Channels.GoboShake, false],
        [Channels.Prism, false],
        [Channels.PrismRotation, false],
        [Channels.Focus, false]
    ];

    public static readonly icon = (
        <svg xmlns="http://www.w3.org/2000/svg" version="1.0" height={24} viewBox="0 0 574.000000 574.000000" preserveAspectRatio="xMidYMid meet">
            <g transform="translate(0.000000,574.000000) scale(0.100000,-0.100000)" fill="currentColor" stroke="none">
                <path d="M2650 5636 c-567 -82 -1039 -444 -1263 -966 -87 -205 -122 -381 -122 -625 0 -275 42 -462 155 -701 212 -444 621 -764 1122 -876 91 -20 128 -23 328 -23 249 1 328 13 513 76 491 168 878 570 1025 1064 49 165 57 229 57 460 0 247 -13 331 -81 528 -174 499 -589 885 -1099 1022 -182 49 -457 66 -635 41z m487 -235 c580 -119 1006 -567 1100 -1156 21 -131 13 -373 -16 -495 -113 -483 -443 -856 -896 -1013 -173 -60 -248 -72 -455 -72 -255 0 -404 33 -612 136 -392 194 -656 536 -750 972 -31 145 -31 398 1 545 24 115 73 257 121 352 123 245 369 489 620 615 126 63 331 122 485 139 89 9 303 -3 402 -23z" />
                <path d="M2703 5349 c-223 -26 -493 -140 -655 -276 -69 -57 -196 -191 -246 -258 -69 -92 -165 -287 -197 -400 -220 -765 269 -1539 1054 -1670 158 -27 377 -17 531 23 486 128 836 487 961 986 30 119 37 360 15 497 -65 394 -295 726 -647 934 -233 138 -529 197 -816 164z m292 -213 c69 -32 137 -109 160 -181 50 -159 -37 -332 -191 -380 -201 -63 -398 78 -398 285 0 120 59 216 166 269 81 41 185 44 263 7z m-673 -429 c99 -58 152 -149 152 -267 1 -122 -54 -212 -167 -272 -61 -33 -203 -33 -264 0 -99 52 -159 139 -170 244 -14 133 73 268 202 316 17 7 69 10 116 9 71 -3 93 -7 131 -30z m1373 6 c134 -70 198 -232 149 -376 -19 -57 -92 -141 -148 -169 -62 -32 -175 -36 -246 -9 -200 75 -256 340 -106 494 20 21 60 50 89 63 46 22 63 25 137 21 61 -2 96 -9 125 -24z m-699 -397 c188 -85 232 -339 84 -486 -118 -119 -307 -118 -428 1 -48 48 -69 89 -82 162 -29 155 71 308 227 347 54 13 139 2 199 -24z m-697 -386 c66 -31 114 -73 147 -132 26 -48 29 -62 29 -148 0 -85 -3 -100 -27 -141 -61 -103 -135 -150 -248 -157 -131 -7 -236 53 -292 167 -33 66 -33 196 0 263 37 74 108 136 182 159 51 15 163 9 209 -11z m1377 -4 c117 -54 177 -147 178 -276 0 -58 -4 -85 -21 -120 -56 -114 -140 -171 -264 -178 -67 -4 -83 -1 -138 23 -234 105 -239 432 -9 548 73 36 180 38 254 3z m-680 -427 c56 -27 117 -88 146 -147 19 -38 23 -63 23 -132 0 -76 -3 -91 -30 -139 -35 -64 -119 -131 -189 -151 -62 -17 -153 -7 -214 24 -182 93 -224 323 -86 475 86 96 236 126 350 70z" />
                <path d="M562 4592 l-23 -4 4 -901 c3 -799 6 -912 21 -987 68 -343 216 -623 455 -860 249 -248 546 -400 901 -461 92 -16 1624 -24 1783 -10 414 38 753 201 1039 500 214 223 349 477 420 789 22 96 22 111 25 1014 l4 917 -258 3 c-142 2 -268 2 -280 0 -21 -3 -21 -5 -8 -41 7 -21 22 -83 33 -138 84 -411 34 -822 -144 -1188 -230 -474 -651 -831 -1149 -974 -162 -46 -267 -62 -455 -68 -236 -7 -396 12 -600 74 -626 189 -1102 693 -1265 1340 -45 180 -59 503 -30 697 14 95 46 242 60 278 6 16 -12 18 -252 20 -142 2 -268 2 -281 0z" />
                <path d="M745 1164 c-196 -24 -363 -162 -434 -358 -25 -70 -25 -75 -26 -376 l0 -305 2583 -3 2582 -2 0 293 c0 232 -3 305 -16 352 -46 179 -177 318 -361 383 -45 15 -201 17 -2173 18 -1169 1 -2138 0 -2155 -2z m2496 -205 c38 -40 46 -87 24 -133 -32 -66 -36 -67 -411 -64 l-336 3 -29 33 c-23 26 -29 42 -29 78 0 39 5 51 34 80 l34 34 342 0 342 0 29 -31z" />
            </g>
        </svg>
    )

    render(t?: (key: string, fallback?: string) => string) {
        const translate = t ?? ((key: string, fallback?: string) => fallback ?? key);

        const panRaw = `var(--dmx-ch-${this.chIdx(Channels.Pan.id)})`;
        const tiltRaw = `var(--dmx-ch-${this.chIdx(Channels.Tilt.id)})`;
        const movementSpeed = `var(--dmx-ch-${this.chIdx(Channels.PanTiltSpeed.id)})`;
        const colorChannel = this.chIdx(Channels.Color.id);
        const dimmerChannel = this.chIdx(Channels.Dimmer.id);
        const strobeChannel = this.chIdx(Channels.Strobe.id);
        const dimmerVar = dimmerChannel === null ? "default-255" : String(dimmerChannel);
        const dimmerRaw = `var(--dmx-ch-${dimmerVar})`;
        const dimmerScale = `calc(${dimmerRaw} / 255)`;
        const colorRaw = colorChannel === null ? "0" : `var(--dmx-ch-${colorChannel})`;
        const strobeVar = strobeChannel === null ? "default-0" : String(strobeChannel);
        const strobeStyle: React.CSSProperties | undefined =
            strobeChannel === null
                ? undefined
                : {
                    animationName: "dmx-strobe",
                    animationTimingFunction: "steps(1, end)",
                    animationIterationCount: "infinite",
                    animationDuration: `calc(0.05s + (1 - (var(--dmx-ch-${strobeVar}) / 255)) * 1.2s)`,
                    ["--dmx-strobe-enabled" as any]: `var(--dmx-ch-${strobeVar}-nz)`,
                };

        const rotation =
            typeof this.rotation === "number" && Number.isFinite(this.rotation)
                ? this.rotation
                : 0;
        const beamHeightRaw = Number(this.beam_height);
        const beamHeight = clamp(
            Number.isFinite(beamHeightRaw) ? beamHeightRaw : PAR_LED_BEAM_HEIGHT_DEFAULT,
            PAR_LED_BEAM_HEIGHT_MIN,
            PAR_LED_BEAM_HEIGHT_MAX,
        );
        const beamOffsetPx = beamHeight * 0.04;
        const size = 50;
        const headSize = 80;
        const beamLength = Math.round(beamHeight * 1.25);
        const beamBaseA = { x: 79.5, y: 7.38 };
        const beamBaseB = { x: 44.5, y: 7.38 };
        const beamBaseMid = {
            x: (beamBaseA.x + beamBaseB.x) / 2,
            y: (beamBaseA.y + beamBaseB.y) / 2,
        };
        const baseVec = { x: beamBaseB.x - beamBaseA.x, y: beamBaseB.y - beamBaseA.y };
        const beamDirRaw = { x: baseVec.y, y: -baseVec.x };
        const beamDirLen = Math.hypot(beamDirRaw.x, beamDirRaw.y) || 1;
        const beamDir = {
            x: (beamDirRaw.x / beamDirLen) * beamLength,
            y: (beamDirRaw.y / beamDirLen) * beamLength,
        };
        const beamDirFinal = beamDir.x < 0 ? { x: -beamDir.x, y: -beamDir.y } : beamDir;
        const beamDirOut = { x: -beamDirFinal.x, y: -beamDirFinal.y };
        const beamPoints = [
            `${beamBaseA.x},${beamBaseA.y}`,
            `${beamBaseB.x},${beamBaseB.y}`,
            `${beamBaseB.x + beamDirOut.x},${beamBaseB.y + beamDirOut.y}`,
            `${beamBaseA.x + beamDirOut.x},${beamBaseA.y + beamDirOut.y}`,
        ].join(" ");
        return (
            <div
                key={this.id}
                data-device-id={this.id}
                className="absolute cursor-grab active:cursor-grabbing"
                style={{
                    left: `${this.position.x}px`,
                    top: `${this.position.y}px`,
                    transform: "translate(-50%, -50%)",
                }}
            >
                <div className="relative flex flex-col items-center gap-1 select-none">
                    {this.selected && !this.multiSelected && this.rotable ? (
                        <div
                            data-rotate-handle
                            className="absolute -top-5 left-1/2 -translate-x-1/2 h-4 w-4 rounded-full bg-blue-400 border border-blue-200 shadow-[0_0_8px_rgba(59,130,246,0.7)] cursor-grab active:cursor-grabbing"
                            title={translate("lighting.handle.rotate", "Rotate")}
                        />
                    ) : null}
                    <div
                        className="relative flex flex-col items-center gap-1"
                        style={{ transform: `rotate(${rotation}deg)` }}
                    >
                        <div className="relative flex flex-col items-center gap-1">
                            <div
                                style={
                                    {
                                        display: "flex",
                                        flexDirection: "column",
                                        alignItems: "center",
                                        overflow: "visible",
                                        ["--pan" as any]: panRaw
                                            ? `calc((${panRaw} / 255) * 540deg - 270deg)`
                                            : "0deg",
                                        ["--pan3d" as any]: panRaw
                                            ? `calc((${panRaw} / 255) * 360deg - 180deg)`
                                            : "0deg",
                                        ["--tilt" as any]: tiltRaw
                                            ? `calc((${tiltRaw} / 255) * 270deg - 135deg)`
                                            : "0deg",
                                        ["--min" as any]: "0.43",
                                        ["--sx" as any]: "max(var(--min), abs(cos(var(--pan3d))))",
                                        ["--beamDimmer" as any]: dimmerScale,
                                    } as React.CSSProperties
                                }
                            >
                                <div
                                    className="relative"
                                    style={{ width: `${headSize}px`, height: `${headSize}px` } as React.CSSProperties}
                                >
                                    <div
                                        className="absolute inset-0 pointer-events-none"
                                        style={strobeStyle}
                                    >
                                        <svg
                                            xmlns="http://www.w3.org/2000/svg"
                                            width={headSize}
                                            height={headSize}
                                            viewBox="0 0 124 124"
                                            style={
                                                {
                                                    overflow: "visible",
                                                    position: "absolute",
                                                    inset: 0,
                                                    transform:
                                                        "perspective(260px) rotateY(var(--pan3d)) translateX(calc(sin(var(--pan)) * 6px))",
                                                    transformStyle: "preserve-3d",
                                                    transition: `linear calc(${movementSpeed} * 1.275ms)`
                                                } as React.CSSProperties
                                            }
                                        >
                                            <defs>
                                                {COLOR_WHEEL_BANDS.map((band) => (
                                                    <linearGradient
                                                        key={band.value}
                                                        id={`beam-ray-${this.id}-${band.value}`}
                                                        x1={beamBaseMid.x}
                                                        y1={beamBaseMid.y}
                                                        x2={beamBaseMid.x + beamDirOut.x}
                                                        y2={beamBaseMid.y + beamDirOut.y}
                                                        gradientUnits="userSpaceOnUse"
                                                    >
                                                        <stop offset="0%" stopColor={band.color} stopOpacity="0.65" />
                                                        <stop offset="45%" stopColor={band.color} stopOpacity="0.2" />
                                                        <stop offset="100%" stopColor={band.color} stopOpacity="0" />
                                                    </linearGradient>
                                                ))}
                                            </defs>
                                            <g
                                                style={
                                                    {
                                                        transform: "rotate(var(--tilt))",
                                                        transformOrigin: "62px 55px",
                                                        transition: `linear calc(${movementSpeed} * 1.275ms)`
                                                    } as React.CSSProperties
                                                }
                                            >
                                                {COLOR_WHEEL_BANDS.map((band) => (
                                                    <polygon
                                                        key={band.value}
                                                        points={beamPoints}
                                                        fill={`url(#beam-ray-${this.id}-${band.value})`}
                                                        style={
                                                            {
                                                                opacity: `calc((${buildWheelOpacityExpr(colorRaw, band.lower, band.upper)}) * var(--beamDimmer, 1))`,
                                                            } as React.CSSProperties
                                                        }
                                                    />
                                                ))}
                                            </g>
                                        </svg>
                                    </div>
                                    <div className="absolute inset-0 pointer-events-none">
                                        <svg
                                            xmlns="http://www.w3.org/2000/svg"
                                            width={headSize}
                                            height={headSize}
                                            viewBox="0 0 124 124"
                                            style={
                                                {
                                                    overflow: "visible",
                                                    position: "absolute",
                                                    inset: 0,
                                                    transform:
                                                        "perspective(260px) rotateY(var(--pan3d)) translateX(calc(sin(var(--pan)) * 6px))",
                                                    transformStyle: "preserve-3d",
                                                    transition: `linear calc(${movementSpeed} * 1.275ms)`
                                                } as React.CSSProperties
                                            }
                                        >
                                            <g
                                                style={
                                                    {
                                                        transform: "rotate(var(--tilt))",
                                                        transformOrigin: "62px 55px",
                                                        transition: `linear calc(${movementSpeed} * 1.275ms)`
                                                    } as React.CSSProperties
                                                }
                                            >
                                                <path
                                                    d="M 10 1 L 0 31 L 0 61 L 10 71 L 30 71 L 40 61 L 40 31 L 30 1 L 30 0 L 10 0 Z"
                                                    fill="#000"
                                                    transform="translate(27 6) scale(1.75 1.38)"
                                                />
                                            </g>
                                        </svg>
                                        <div
                                            style={
                                                {
                                                    overflow: "visible",
                                                    position: "absolute",
                                                    left: "50%",
                                                    bottom: -Math.round(size * 0.18),
                                                    transform: "translateX(-50%)",
                                                } as React.CSSProperties
                                            }
                                            className="bg-black rounded-t w-12 h-3 flex m-auto"
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>
                        {this.selected && !this.multiSelected ? (
                            <div
                                data-beam-handle
                                className="absolute z-10 h-3 w-3 rounded-full bg-amber-300 border border-amber-100 shadow-[0_0_8px_rgba(251,191,36,0.6)] cursor-ns-resize"
                                style={{
                                    left: "50%",
                                    top: `calc(32% - ${beamOffsetPx}px)`,
                                    transform: "translate(-50%, -50%)",
                                }}
                                title={translate("lighting.handle.beamRange", "Beam range")}
                            />
                        ) : null}
                    </div>
                    <div
                        className={`${this.selected ? "opacity-100" : "opacity-40"} flex items-center gap-1 px-2 py-1 rounded bg-black/70 border border-white/5 text-[10px] uppercase tracking-wide text-gray-200`}
                    >
                        <span>{this.name}</span>
                    </div>
                </div>
            </div>
        );
    }
}

export default BeamLight;
