import type { CSSProperties } from "react";
import Device from "./Device";
import { clamp } from "../helpers";
import {
    PAR_LED_BEAM_HEIGHT_DEFAULT,
    PAR_LED_BEAM_HEIGHT_MAX,
    PAR_LED_BEAM_HEIGHT_MIN,
} from "../constants";
import { Channels } from "./Channel";

class ParLed extends Device {
    public static readonly ID = "PAR_LED" as const;
    public static readonly LABEL = "Par Led" as const;
    public static readonly DESCRIPTION = "lighting.deviceType.parLed" as const;
    public static readonly SUPPORT = [
        [Channels.Dimmer, false],
        [Channels.Red, true],
        [Channels.Green, true],
        [Channels.Blue, true],
        [Channels.White, false],
        [Channels.Ambar, false],
        [Channels.UV, false],
        [Channels.Strobe, false]
    ]
    public static readonly icon = (<svg className="size-5" version="1.0" xmlns="http://www.w3.org/2000/svg"
        width="400.000000pt" height="400.000000pt" viewBox="0 0 400.000000 400.000000"
        preserveAspectRatio="xMidYMid meet">

        <g transform="translate(0.000000,400.000000) scale(0.100000,-0.100000)"
            fill="currentColor" stroke="none">
            <path d="M1840 3994 c-500 -46 -944 -259 -1286 -616 -284 -298 -458 -650 -530
-1073 -24 -139 -24 -471 0 -610 72 -423 246 -775 530 -1073 309 -323 687 -521
1141 -598 139 -24 471 -24 610 0 454 77 832 275 1141 598 284 298 458 650 530
1073 24 139 24 471 0 610 -72 423 -246 775 -530 1073 -308 321 -694 525 -1136
597 -94 15 -382 27 -470 19z m515 -274 c694 -149 1215 -672 1367 -1370 20 -93
22 -132 22 -350 0 -218 -2 -257 -22 -350 -152 -700 -672 -1220 -1372 -1372
-93 -20 -132 -22 -350 -22 -218 0 -257 2 -350 22 -701 152 -1220 671 -1372
1372 -20 93 -22 132 -22 350 0 218 2 257 22 350 158 728 722 1267 1449 1385
136 22 497 14 628 -15z"/>
            <path d="M1820 3639 c-707 -81 -1277 -594 -1430 -1287 -64 -285 -46 -598 50
-884 137 -408 446 -760 835 -948 461 -223 989 -223 1450 0 389 188 698 540
835 948 140 418 112 862 -80 1257 -299 619 -978 992 -1660 914z m331 -352 c67
-32 151 -118 182 -184 18 -40 22 -66 22 -158 0 -92 -4 -118 -22 -158 -31 -66
-115 -152 -182 -184 -51 -25 -66 -28 -166 -28 -100 0 -115 3 -166 28 -67 32
-151 118 -182 184 -18 40 -22 66 -22 158 0 130 16 175 91 255 89 95 154 121
294 117 81 -2 105 -7 151 -30z m-808 -471 c119 -60 176 -122 208 -228 34 -114
21 -208 -46 -318 -50 -83 -134 -150 -209 -166 -11 -3 -25 -6 -31 -7 -5 -2 -14
-5 -20 -8 -12 -7 -101 -4 -132 5 -13 3 -32 8 -43 10 -31 7 -133 70 -166 102
-42 41 -74 100 -93 169 -17 57 -19 153 -5 185 4 8 8 20 9 27 2 6 19 40 39 75
53 96 117 148 216 178 98 30 182 22 273 -24z m1589 26 c8 -6 18 -9 21 -5 4 3
7 1 7 -6 0 -7 5 -9 10 -6 6 3 10 1 10 -6 0 -7 3 -9 6 -6 7 7 40 -15 91 -60 32
-29 100 -136 110 -176 3 -12 8 -53 10 -90 9 -142 -63 -281 -182 -347 -33 -19
-63 -33 -67 -32 -5 1 -8 -2 -8 -8 0 -5 -7 -7 -15 -4 -8 4 -15 1 -15 -5 0 -6
-10 -10 -22 -10 -13 0 -54 0 -91 -1 -37 -1 -73 3 -80 8 -7 5 -25 12 -42 16
-38 9 -113 57 -146 93 -70 76 -108 175 -105 275 4 117 30 187 96 257 40 42
149 110 195 121 46 12 200 6 217 -8z m-779 -496 c119 -60 176 -122 208 -228
34 -114 21 -208 -46 -318 -50 -83 -134 -150 -209 -166 -11 -3 -25 -6 -31 -7
-5 -2 -14 -5 -20 -8 -12 -7 -101 -4 -132 5 -13 3 -32 8 -43 10 -31 7 -133 70
-166 102 -42 41 -74 100 -93 169 -17 57 -19 153 -5 185 4 8 8 20 9 27 2 6 19
40 39 75 53 96 117 148 216 178 98 30 182 22 273 -24z m-890 -433 c6 -4 23 -9
37 -11 14 -2 45 -15 70 -29 48 -29 132 -108 122 -117 -3 -3 0 -6 6 -6 7 0 12
-6 12 -14 0 -8 6 -21 14 -29 50 -49 63 -212 25 -312 -20 -54 -34 -77 -87 -141
-26 -31 -152 -101 -196 -110 -47 -8 -108 -9 -159 0 -53 9 -155 62 -193 101
-36 37 -97 136 -107 175 -36 128 0 279 90 375 28 31 142 102 156 97 4 -1 7 3
7 9 0 5 4 7 10 4 5 -3 17 -2 26 3 21 11 150 16 167 5z m1636 -7 c60 -18 165
-77 192 -109 51 -59 59 -71 59 -84 0 -7 4 -13 9 -13 13 0 33 -86 36 -153 4
-75 -11 -128 -54 -202 -61 -106 -120 -152 -234 -184 -60 -17 -154 -19 -187 -5
-8 4 -20 8 -27 10 -25 5 -125 67 -157 97 -88 85 -127 219 -101 353 7 40 88
187 98 178 3 -3 8 4 12 15 3 12 10 21 15 21 5 0 15 6 22 14 8 7 29 21 47 30
29 16 46 21 88 30 7 1 15 4 18 7 12 12 118 9 164 -5z m-748 -499 c67 -32 151
-118 182 -184 18 -40 22 -66 22 -158 0 -92 -4 -118 -22 -158 -31 -66 -115
-152 -182 -184 -51 -25 -66 -28 -166 -28 -100 0 -115 3 -166 28 -67 32 -151
118 -182 184 -18 40 -22 66 -22 158 0 130 16 175 91 255 89 95 154 121 294
117 81 -2 105 -7 151 -30z"/>
        </g>
    </svg>)

    render(t?: (key: string, fallback?: string) => string) {
        const translate = t ?? ((key: string, fallback?: string) => fallback ?? key);
        const chIndex = (name: string) => {
            const key = this.channels.find((c) => c.name === name)?.key;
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
        const strobeIndex = chIndex("CH_STROBE");

        const dimmerVar = dimmerIndex === null ? "default-255" : String(dimmerIndex);
        const redVar = redIndex === null ? "default-0" : String(redIndex);
        const greenVar = greenIndex === null ? "default-0" : String(greenIndex);
        const blueVar = blueIndex === null ? "default-0" : String(blueIndex);
        const whiteVar = whiteIndex === null ? "default-0" : String(whiteIndex);
        const ambarVar = ambarIndex === null ? "default-0" : String(ambarIndex);
        const uvVar = uvIndex === null ? "default-0" : String(uvIndex);
        const strobeVar = strobeIndex === null ? "default-0" : String(strobeIndex);

        const redRaw = `var(--dmx-ch-${redVar})`;
        const greenRaw = `var(--dmx-ch-${greenVar})`;
        const blueRaw = `var(--dmx-ch-${blueVar})`;
        const whiteRaw = `var(--dmx-ch-${whiteVar})`;
        const ambarRaw = `var(--dmx-ch-${ambarVar})`;
        const uvRaw = `var(--dmx-ch-${uvVar})`;
        const dimmerScale = `calc(var(--dmx-ch-${dimmerVar}) / 255)`;
        const masterScale = dimmerScale;

        const rgbMax = `max(${redRaw}, ${greenRaw}, ${blueRaw})`;
        const rgbAlpha = `calc(${masterScale} * (${rgbMax} / 255))`;
        const rgbColor = `rgba(${redRaw} ${greenRaw} ${blueRaw} / ${rgbAlpha})`;

        const redMix = `min(255, calc(${redRaw} + ${whiteRaw} + ${ambarRaw}))`;
        const greenMix = `min(255, calc(${greenRaw} + ${whiteRaw} + ${ambarRaw}))`;
        const blueMix = `min(255, calc(${blueRaw} + ${whiteRaw} + ${uvRaw}))`;
        const mixMax = `max(${redMix}, ${greenMix}, ${blueMix})`;
        const lensAlpha = `calc(${masterScale} * (${mixMax} / 255))`;
        const lensColor = `rgba(${redMix} ${greenMix} ${blueMix} / ${lensAlpha})`;

        const whiteAlpha = `calc(${masterScale} * (${whiteRaw} / 255))`;
        const ambarAlpha = `calc(${masterScale} * (${ambarRaw} / 255))`;
        const uvAlpha = `calc(${masterScale} * (${uvRaw} / 255))`;
        const strobeStyle: CSSProperties | undefined =
            strobeIndex === null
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
        return <div
            key={this.id}
            data-device-id={this.id}
            className={`absolute cursor-grab active:cursor-grabbing
                }`}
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
                        <div className="absolute inset-0 pointer-events-none" style={strobeStyle}>
                            {[
                                { key: "rgb", color: rgbColor },
                                { key: "white", color: `rgba(255 255 255 / ${whiteAlpha})` },
                                { key: "ambar", color: `rgba(255 180 80 / ${ambarAlpha})` },
                                { key: "uv", color: `rgba(170 80 255 / ${uvAlpha})` },
                            ].map((layer) => (
                                <div
                                    key={layer.key}
                                    className="absolute -z-10 pointer-events-none"
                                    style={{
                                        width: 48,
                                        height: beamHeight,
                                        background: `radial-gradient(ellipse at top, ${layer.color} 0%, ${layer.color} 40%, transparent 70%)`,
                                        transform: "translate(-50%, 10px)",
                                        left: "50%",
                                        top: "32%",
                                        opacity: ".4",
                                        mixBlendMode: "screen",
                                    }}
                                />
                            ))}
                        </div>
                        <div className={`bg-gray-800 hover:bg-gray-700 rounded-full transition-transform duration-75 ${this.selected ? "drop-shadow-[0_0_12px_rgba(255,255,255,0.3)]" : "shadow-[0_6px_16px_rgba(0,0,0,0.45)]"}`}>
                            <div
                                className="relative size-12 rounded-full border border-gray-800 flex items-center justify-center shadow-lg"
                                style={{
                                    backgroundImage: "url('./icons/par_led.svg')",
                                    backgroundSize: "cover",
                                    backgroundColor: lensColor,
                                }}
                            >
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
        </div>;
    }
}

export default ParLed;
