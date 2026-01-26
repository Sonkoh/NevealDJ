import React, { useEffect, useRef, type CSSProperties } from "react";
import Device from "./Device";
import { clamp } from "../helpers";
import {
    PAR_LED_BEAM_HEIGHT_DEFAULT,
    PAR_LED_BEAM_HEIGHT_MAX,
    PAR_LED_BEAM_HEIGHT_MIN,
} from "../constants";
import { Channels } from "./Channel";

type BeamCanvasProps = {
    beamHeight: number;
    beamWidth: number;
    rotation: number;
    panVar: string | null;
    tiltVar: string | null;
    colorVar: string | null;
    dimmerVar: string;
    redVar: string;
    greenVar: string;
    blueVar: string;
    whiteVar: string;
    ambarVar: string;
    uvVar: string;
};

const BeamCanvas = ({
    beamHeight,
    beamWidth,
    rotation,
    panVar,
    tiltVar,
    colorVar,
    dimmerVar,
    redVar,
    greenVar,
    blueVar,
    whiteVar,
    ambarVar,
    uvVar,
}: BeamCanvasProps) => {
    const wrapperRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const lastValuesRef = useRef<string>("");

    useEffect(() => {
        const canvas = canvasRef.current;
        const wrapper = wrapperRef.current;
        if (!canvas || !wrapper) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        let raf = 0;
        let lastStamp = 0;

        const clampByte = (value: number) => Math.max(0, Math.min(255, value));
        const hslToRgb = (h: number, s: number, l: number) => {
            const c = (1 - Math.abs(2 * l - 1)) * s;
            const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
            const m = l - c / 2;
            let r = 0;
            let g = 0;
            let b = 0;
            if (h < 60) {
                r = c;
                g = x;
            } else if (h < 120) {
                r = x;
                g = c;
            } else if (h < 180) {
                g = c;
                b = x;
            } else if (h < 240) {
                g = x;
                b = c;
            } else if (h < 300) {
                r = x;
                b = c;
            } else {
                r = c;
                b = x;
            }
            return {
                r: clampByte((r + m) * 255),
                g: clampByte((g + m) * 255),
                b: clampByte((b + m) * 255),
            };
        };
        const readVar = (style: CSSStyleDeclaration, key: string | null, fallback: number) => {
            if (!key) return fallback;
            const raw = style.getPropertyValue(`--dmx-ch-${key}`).trim();
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) return fallback;
            return clampByte(parsed);
        };

        const draw = (stamp: number) => {
            if (stamp - lastStamp < 33) {
                raf = requestAnimationFrame(draw);
                return;
            }
            lastStamp = stamp;
            const style = getComputedStyle(document.documentElement);
            const dimmer = readVar(style, dimmerVar, 255);
            const red = readVar(style, redVar, 0);
            const green = readVar(style, greenVar, 0);
            const blue = readVar(style, blueVar, 0);
            const white = readVar(style, whiteVar, 0);
            const ambar = readVar(style, ambarVar, 0);
            const uv = readVar(style, uvVar, 0);
            const colorWheel = readVar(style, colorVar, 0);
            const pan = readVar(style, panVar, 128);
            const tilt = readVar(style, tiltVar, 128);

            let baseRed = red;
            let baseGreen = green;
            let baseBlue = blue;
            if (colorVar && baseRed === 0 && baseGreen === 0 && baseBlue === 0) {
                const hue = (colorWheel / 255) * 360;
                const { r, g, b } = hslToRgb(hue, 1, 0.6);
                baseRed = r;
                baseGreen = g;
                baseBlue = b;
            } else if (!colorVar && baseRed === 0 && baseGreen === 0 && baseBlue === 0) {
                baseRed = 255;
                baseGreen = 255;
                baseBlue = 255;
            }

            const signature = [
                dimmer,
                baseRed,
                baseGreen,
                baseBlue,
                white,
                ambar,
                uv,
                colorWheel,
                pan,
                tilt,
                beamHeight,
                beamWidth,
                rotation,
            ].join("|");
            if (signature === lastValuesRef.current) {
                raf = requestAnimationFrame(draw);
                return;
            }
            lastValuesRef.current = signature;

            const dpr = window.devicePixelRatio || 1;
            const width = Math.max(1, Math.round(beamWidth));
            const height = Math.max(1, Math.round(beamHeight));
            if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
                canvas.width = Math.round(width * dpr);
                canvas.height = Math.round(height * dpr);
                canvas.style.width = `${width}px`;
                canvas.style.height = `${height}px`;
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            } else {
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            }

            const panDeg = (pan / 255) * 360 - 180;
            const tiltNorm = tilt / 255;
            const scaleY = 0.7 + tiltNorm * 0.6;
            const scaleX = 0.75 + (1 - tiltNorm) * 0.35;
            wrapper.style.transform = `translate(-50%, 10px) rotate(${rotation + panDeg}deg) scale(${scaleX}, ${scaleY})`;

            ctx.clearRect(0, 0, width, height);
            ctx.globalCompositeOperation = "lighter";

            const centerX = width / 2;
            const baseWidth = Math.max(10, width * 0.25);
            const endWidth = Math.max(baseWidth + 10, width);
            const dimmerScale = dimmer / 255;

            const rgbMax = Math.max(baseRed, baseGreen, baseBlue);
            const rgbAlpha = (dimmerScale * (rgbMax / 255)) * 0.8;
            const whiteAlpha = (dimmerScale * (white / 255)) * 0.7;
            const ambarAlpha = (dimmerScale * (ambar / 255)) * 0.7;
            const uvAlpha = (dimmerScale * (uv / 255)) * 0.7;

            const drawLayer = (r: number, g: number, b: number, alpha: number) => {
                if (alpha <= 0) return;
                const gradient = ctx.createRadialGradient(centerX, 0, 0, centerX, height, endWidth / 2);
                gradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha})`);
                gradient.addColorStop(0.4, `rgba(${r}, ${g}, ${b}, ${alpha * 0.5})`);
                gradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
                ctx.fillStyle = gradient;
                ctx.beginPath();
                ctx.moveTo(centerX - baseWidth / 2, 0);
                ctx.lineTo(centerX + baseWidth / 2, 0);
                ctx.lineTo(centerX + endWidth / 2, height);
                ctx.lineTo(centerX - endWidth / 2, height);
                ctx.closePath();
                ctx.fill();
            };

            drawLayer(baseRed, baseGreen, baseBlue, rgbAlpha);
            drawLayer(255, 255, 255, whiteAlpha);
            drawLayer(255, 180, 80, ambarAlpha);
            drawLayer(170, 80, 255, uvAlpha);

            raf = requestAnimationFrame(draw);
        };

        raf = requestAnimationFrame(draw);
        return () => {
            if (raf) cancelAnimationFrame(raf);
        };
    }, [
        ambarVar,
        beamHeight,
        beamWidth,
        blueVar,
        colorVar,
        dimmerVar,
        greenVar,
        panVar,
        redVar,
        rotation,
        tiltVar,
        uvVar,
        whiteVar,
    ]);

    return (
        <div
            ref={wrapperRef}
            className="absolute pointer-events-none"
            style={{
                left: "50%",
                top: "0%",
                width: `${beamWidth}px`,
                height: `${beamHeight}px`,
                transformOrigin: "50% 0%",
            }}
        >
            <canvas ref={canvasRef} />
        </div>
    );
};

class BeamLight extends Device {
    public static readonly ID = "BEAM_LIGHT" as const;
    public static readonly LABEL = "Beam" as const;
    public static readonly DESCRIPTION = "lighting.deviceType.beamLight" as const;
    public static readonly SUPPORT = [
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
    ]
    public static readonly icon = (<svg xmlns="http://www.w3.org/2000/svg" version="1.0" height={24} viewBox="0 0 574.000000 574.000000" preserveAspectRatio="xMidYMid meet">

        <g transform="translate(0.000000,574.000000) scale(0.100000,-0.100000)" fill="currentColor" stroke="none">
            <path d="M2650 5636 c-567 -82 -1039 -444 -1263 -966 -87 -205 -122 -381 -122 -625 0 -275 42 -462 155 -701 212 -444 621 -764 1122 -876 91 -20 128 -23 328 -23 249 1 328 13 513 76 491 168 878 570 1025 1064 49 165 57 229 57 460 0 247 -13 331 -81 528 -174 499 -589 885 -1099 1022 -182 49 -457 66 -635 41z m487 -235 c580 -119 1006 -567 1100 -1156 21 -131 13 -373 -16 -495 -113 -483 -443 -856 -896 -1013 -173 -60 -248 -72 -455 -72 -255 0 -404 33 -612 136 -392 194 -656 536 -750 972 -31 145 -31 398 1 545 24 115 73 257 121 352 123 245 369 489 620 615 126 63 331 122 485 139 89 9 303 -3 402 -23z" />
            <path d="M2703 5349 c-223 -26 -493 -140 -655 -276 -69 -57 -196 -191 -246 -258 -69 -92 -165 -287 -197 -400 -220 -765 269 -1539 1054 -1670 158 -27 377 -17 531 23 486 128 836 487 961 986 30 119 37 360 15 497 -65 394 -295 726 -647 934 -233 138 -529 197 -816 164z m292 -213 c69 -32 137 -109 160 -181 50 -159 -37 -332 -191 -380 -201 -63 -398 78 -398 285 0 120 59 216 166 269 81 41 185 44 263 7z m-673 -429 c99 -58 152 -149 152 -267 1 -122 -54 -212 -167 -272 -61 -33 -203 -33 -264 0 -99 52 -159 139 -170 244 -14 133 73 268 202 316 17 7 69 10 116 9 71 -3 93 -7 131 -30z m1373 6 c134 -70 198 -232 149 -376 -19 -57 -92 -141 -148 -169 -62 -32 -175 -36 -246 -9 -200 75 -256 340 -106 494 20 21 60 50 89 63 46 22 63 25 137 21 61 -2 96 -9 125 -24z m-699 -397 c188 -85 232 -339 84 -486 -118 -119 -307 -118 -428 1 -48 48 -69 89 -82 162 -29 155 71 308 227 347 54 13 139 2 199 -24z m-697 -386 c66 -31 114 -73 147 -132 26 -48 29 -62 29 -148 0 -85 -3 -100 -27 -141 -61 -103 -135 -150 -248 -157 -131 -7 -236 53 -292 167 -33 66 -33 196 0 263 37 74 108 136 182 159 51 15 163 9 209 -11z m1377 -4 c117 -54 177 -147 178 -276 0 -58 -4 -85 -21 -120 -56 -114 -140 -171 -264 -178 -67 -4 -83 -1 -138 23 -234 105 -239 432 -9 548 73 36 180 38 254 3z m-680 -427 c56 -27 117 -88 146 -147 19 -38 23 -63 23 -132 0 -76 -3 -91 -30 -139 -35 -64 -119 -131 -189 -151 -62 -17 -153 -7 -214 24 -182 93 -224 323 -86 475 86 96 236 126 350 70z" />
            <path d="M562 4592 l-23 -4 4 -901 c3 -799 6 -912 21 -987 68 -343 216 -623 455 -860 249 -248 546 -400 901 -461 92 -16 1624 -24 1783 -10 414 38 753 201 1039 500 214 223 349 477 420 789 22 96 22 111 25 1014 l4 917 -258 3 c-142 2 -268 2 -280 0 -21 -3 -21 -5 -8 -41 7 -21 22 -83 33 -138 84 -411 34 -822 -144 -1188 -230 -474 -651 -831 -1149 -974 -162 -46 -267 -62 -455 -68 -236 -7 -396 12 -600 74 -626 189 -1102 693 -1265 1340 -45 180 -59 503 -30 697 14 95 46 242 60 278 6 16 -12 18 -252 20 -142 2 -268 2 -281 0z" />
            <path d="M745 1164 c-196 -24 -363 -162 -434 -358 -25 -70 -25 -75 -26 -376 l0 -305 2583 -3 2582 -2 0 293 c0 232 -3 305 -16 352 -46 179 -177 318 -361 383 -45 15 -201 17 -2173 18 -1169 1 -2138 0 -2155 -2z m2496 -205 c38 -40 46 -87 24 -133 -32 -66 -36 -67 -411 -64 l-336 3 -29 33 c-23 26 -29 42 -29 78 0 39 5 51 34 80 l34 34 342 0 342 0 29 -31z" />
        </g>
    </svg>)

    render(t?: (key: string, fallback?: string) => string) {
        const translate = t ?? ((key: string, fallback?: string) => fallback ?? key);
        const chIndex = (name: string) => {
            const key = this.channels?.find((c) => c.name === name)?.key;
            if (key === undefined) return null;
            return key + this.assigned_channel;
        };

        const dimmerIndex = chIndex("CH_DIMMER");
        const redIndex = chIndex("CH_RED");
        const greenIndex = chIndex("CH_GREEN");
        const blueIndex = chIndex("CH_BLUE");
        const whiteIndex = chIndex("CH_WHITE");
        const ambarIndex = chIndex("CH_AMBAR");
        const uvIndex = chIndex("CH_UV");
        const colorIndex = chIndex("CH_COLOR");
        const panIndex = chIndex("CH_PAN");
        const tiltIndex = chIndex("CH_TILT");

        const dimmerVar = dimmerIndex === null ? "default-255" : String(dimmerIndex);
        const redVar = redIndex === null ? "default-0" : String(redIndex);
        const greenVar = greenIndex === null ? "default-0" : String(greenIndex);
        const blueVar = blueIndex === null ? "default-0" : String(blueIndex);
        const whiteVar = whiteIndex === null ? "default-0" : String(whiteIndex);
        const ambarVar = ambarIndex === null ? "default-0" : String(ambarIndex);
        const uvVar = uvIndex === null ? "default-0" : String(uvIndex);
        const colorVar = colorIndex === null ? null : String(colorIndex);
        const panVar = panIndex === null ? null : String(panIndex);
        const tiltVar = tiltIndex === null ? null : String(tiltIndex);
        const panRaw = panVar ? `var(--dmx-ch-${panVar})` : "var(--dmx-ch-default-0)";
        const tiltRaw = tiltVar ? `var(--dmx-ch-${tiltVar})` : "var(--dmx-ch-default-0)";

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
        const beamWidth = 140;
        const beamOffsetPx = beamHeight * 0.04;
        const size = 50;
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
                            {/* <BeamCanvas
                                beamHeight={beamHeight}
                                beamWidth={beamWidth}
                                rotation={rotation}
                                panVar={panVar}
                                tiltVar={tiltVar}
                                colorVar={colorVar}
                                dimmerVar={dimmerVar}
                                redVar={redVar}
                                greenVar={greenVar}
                                blueVar={blueVar}
                                whiteVar={whiteVar}
                                ambarVar={ambarVar}
                                uvVar={uvVar}
                            /> */}
                            {/* <div className="flex flex-col">
                                <svg
                                    xmlns="http://www.w3.org/2000/svg"
                                    width="50"
                                    height="50"
                                    viewBox="0 0 100 100"
                                    fill="none"
                                >
                                    <rect
                                        x="25"
                                        width="50"
                                        height="100"
                                        rx="16"
                                        fill="#F97316"
                                        style={{transformOrigin: "center", transform: "rotate(var(--rot))"}}
                                    />
                                </svg>

                                <svg
                                    xmlns="http://www.w3.org/2000/svg"
                                    width="50"
                                    height="20"
                                    viewBox="0 0 100 50"
                                    fill="none"
                                >
                                    <rect
                                        width="100"
                                        height="50"
                                        rx="16"
                                        fill="#F97316"
                                    />
                                </svg>
                            </div> */}
                            <div
                                style={
                                    {
                                        display: "flex",
                                        flexDirection: "column",
                                        alignItems: "center",
                                        overflow: "visible",
                                        ["--pan" as any]: `calc((${panRaw} / 255) * 360deg - 180deg)`,
                                        ["--tilt" as any]: `calc((${tiltRaw} / 255) * 180deg - 90deg)`,
                                        ["--min" as any]: "0.35",
                                        ["--sx" as any]: "max(var(--min), abs(cos(var(--pan))))",
                                    } as React.CSSProperties
                                }
                            >
                                <svg
                                    xmlns="http://www.w3.org/2000/svg"
                                    width={size}
                                    height={size}
                                    viewBox="0 0 124 124"
                                    style={{ overflow: "visible" } as React.CSSProperties}
                                >
                                    <rect
                                        x="27"
                                        y="18"
                                        width="70"
                                        height="86"
                                        rx="16"
                                        fill="#F97316"
                                        style={
                                            {
                                                transformBox: "fill-box",
                                                transformOrigin: "center center",
                                                transform: "rotate(var(--tilt)) scaleX(var(--sx))",
                                            } as React.CSSProperties
                                        }
                                    />
                                </svg>

                                <svg
                                    xmlns="http://www.w3.org/2000/svg"
                                    width={size}
                                    height={Math.round(size * 0.35)}
                                    viewBox="0 0 124 40"
                                    style={{ overflow: "visible" } as React.CSSProperties}
                                >
                                    <rect x="12" y="4" width="100" height="32" rx="16" fill="#F97316" />
                                </svg>
                            </div>

                            <div className={`bg-gray-800 hover:bg-gray-700 rounded-full transition-transform duration-75 ${this.selected ? "drop-shadow-[0_0_12px_rgba(255,255,255,0.3)]" : "shadow-[0_6px_16px_rgba(0,0,0,0.45)]"}`}>
                                <div
                                    className="relative size-12 rounded-full border border-gray-800 flex items-center justify-center shadow-lg"
                                    style={{
                                        backgroundColor: "rgba(0,0,0,0.6)",
                                    }}
                                />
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
