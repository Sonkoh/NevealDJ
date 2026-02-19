import Fader from "@/components/Fader";
import { useI18n } from "@/i18n";
import { invoke } from "@tauri-apps/api/core";
import { createContext, useContext, useEffect, memo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Track } from "./shared";
import { useBrowser } from "./Browser/BrowserContext";
import { useNotify } from "@/notifications/NotificationsContext";

function DeckPitchFader() {
    const { t } = useI18n();
    return (
        <div className="module p-1 flex flex-col items-center gap-2">
            <div className="flex-1">
                <Fader min={0} max={255} value={128} ticks={11} className="m-0! h-full! max-h-full!" />
            </div>
            <b className="text-[.6em] text-gray-400">{t("deck.tempo")}</b>
        </div>
    );
}

interface DeckData {
    id: number,
    playback: number,
    playing: boolean,
    track: Track | null
}

interface WaveformData {
    peaks: number[];
    rms: number[];
    duration: number;
}

interface DeckContextValue {
    data: DeckData;
    setData: Dispatch<SetStateAction<DeckData>>;
}

const DeckContext = createContext<DeckContextValue | null>(null);

function useDeckContext() {
    const ctx = useContext(DeckContext);
    if (!ctx) {
        throw new Error("useDeckContext debe usarse dentro de DeckContext.Provider");
    }
    return ctx;
}

function DeckFormatTime(time: number) {
    const minutes = Math.floor(time / 60);
    const seconds = Math.floor(time % 60);
    const centiseconds = Math.floor((time % 1) * 100);

    return (
        String(minutes).padStart(2, '0') + ':' +
        String(seconds).padStart(2, '0') + '.' +
        String(centiseconds).padStart(2, '0')
    );
}


function DeckTopBar() {
    const { t } = useI18n();
    const { data } = useDeckContext();
    const noTrack = t("deck.noTrack");
    return (
        <main className="flex flex-row">
            <div className="module-1 flex px-2 items-center">
                <span className="text-[.8em]">{data.id}</span>
            </div>
            <div className="flex-1 module-1 p-1">
                <h1 className="text-[.8em] text-white/90">{data.track?.title ?? noTrack}</h1>
                <div className="flex justify-between w-full">
                    <p className="text-white/70 text-[.6em]">{data.track?.artist ?? ""} {data.track ? `${data.track.bpm} BPM` : null}</p>
                    <p className="flex gap-1.5 items-end">
                        <span className="text-white/50 text-sm">-00:00.00</span>
                        <span>{DeckFormatTime(data.track ? data.track.duration : 0)}</span>
                    </p>
                </div>
            </div>
        </main>
    );
}

function DeckHotCues() {
    return (
        <main className="flex flex-row">
            {["A", "B", "C", "D", "E", "F", "G", "H"].map((hotCue) => (
                <div key={hotCue} className="module-1 flex-1 cursor-pointer px-1.5 pt-1.5 active:bg-[#0e1116]!">
                    <div className="h-px w-full bg-white/40"></div>
                    <div className="py-0.5 text-[.7em]">{hotCue}</div>
                </div>
            ))}
        </main>
    );
}

function DeckJogWheel() {
    return (
        <div className="rounded-full module-1 shadow">
            <div className="col-start-1 row-start-1 size-[110px] rounded-full border-11 border-white mask-conic-from-95% mask-conic-to-95% cursor-grab active:cursor-grabbing">
            </div>
        </div>
    );
}

type WaveformProps = {
    trackPath: string | null;
};

const Waveform = memo(function Waveform({ trackPath }: WaveformProps) {
    const notify = useNotify();
    const [loading, setLoading] = useState<boolean>(false);
    const [waveform, setWaveform] = useState<WaveformData | null>(null);

    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [size, setSize] = useState({ width: 0, height: 0 });
    const { t } = useI18n();

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const observer = new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            if (!rect) return;
            setSize({
                width: Math.max(0, Math.floor(rect.width)),
                height: Math.max(0, Math.floor(rect.height)),
            });
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        setWaveform(null);
        if (!trackPath) {
            setLoading(false);
            return;
        }
        let cancelled = false;
        setLoading(true);
        (async () => {
            try {
                const res = await invoke<WaveformData | null>("get_waveform", { path: trackPath });
                if (!cancelled) {
                    setWaveform(res);
                }
            } catch (e) {
                if (!cancelled) {
                    const message = e instanceof Error ? e.message : String(e);
                    notify({ message, kind: "error" });
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [trackPath, notify]);

    useEffect(() => {
        if (!waveform) return;
        if (!canvasRef.current) return;
        if (size.width === 0 || size.height === 0) return;

        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.floor(size.width * dpr));
        canvas.height = Math.max(1, Math.floor(size.height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, size.width, size.height);

        const points = Math.min(waveform.peaks.length, waveform.rms.length);
        if (points === 0) return;

        const baseline = size.height - 1;
        const maxHeight = Math.max(1, size.height - 1);
        const step = points / size.width;
        const peakScale = 0.65;
        const rmsScale = 0.45;
        const gamma = 1.6;

        for (let x = 0; x < size.width; x += 1) {
            const index = Math.min(points - 1, Math.floor(x * step));
            const rawPeak = waveform.peaks[index] ?? 0;
            const rawRms = waveform.rms[index] ?? 0;
            const peak = Math.min(1, Math.pow(rawPeak, gamma) * peakScale);
            const rms = Math.min(1, Math.pow(rawRms, gamma) * rmsScale);

            const peakY = baseline - peak * maxHeight;
            const rmsTop = baseline - rms * maxHeight;
            const xPos = x + 0.5;

            ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
            ctx.beginPath();
            ctx.moveTo(xPos, baseline);
            ctx.lineTo(xPos, peakY);
            ctx.stroke();

            ctx.strokeStyle = "rgba(255, 159, 10, 0.9)";
            ctx.beginPath();
            ctx.moveTo(xPos, baseline);
            ctx.lineTo(xPos, rmsTop);
            ctx.stroke();
        }
    }, [waveform, size.height, size.width]);

    return (
        <div ref={containerRef} className="w-full h-full">
            {!trackPath ? null : loading ? (
                <span className="absolute inset-0 flex items-center justify-center text-[0.6em] text-white/60">
                    {t("common.loading")}
                </span>
            ) : (
                <canvas ref={canvasRef} className="h-full w-full block" />
            )}
        </div>
    );
});

function DeckWaveform() {
    const { data } = useDeckContext();
    const trackPath = data.track?.path ?? null;
    return (
        <div className="module-1 h-6 w-full relative">
            <Waveform trackPath={trackPath} />
        </div>
    );
}

function DeckButtonsPlayPause() {
    const notify = useNotify();
    const { data, setData } = useDeckContext();

    const onClick = () => {
        (async () => {
            try {
                const res = await invoke<DeckData>(!data.playing ? "play_deck" : "pause_deck", { deck: data.id });
                setData((prev) => res ?? prev);
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            }
        })();
    }

    return (
        <main className="px-px pb-px">
            <button className={`w-full module text-[.6em] cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 ${!data.playing ? "border-green-400/70 active:border-green" : "border-red-400/70 active:border-red-400"}`} onClick={onClick}>
                <span className={`material-symbols-outlined text-[2em]! ${!data.playing ? "text-green-400" : "text-red-400"}`} style={{ fontVariationSettings: "'FILL' 1" }}>{data.playing ? "pause" : "play_arrow"}</span>
            </button>
        </main>
    );
}


function DeckButtonsCue() {
    return (
        <main className="px-px pb-px">
            <button className="w-full module text-[.6em] cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 border-white/70 active:border-white">
                CUE
            </button>
        </main>
    );
}

function DeckButtonsSync() {
    return (
        <main className="px-px pb-px">
            <button className="w-full module text-[.6em] cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 border-white/70 active:border-white">
                SYNC
            </button>
        </main>
    );
}

function DeckButtonsSlip() {
    return (
        <main className="px-px pb-px">
            <button className="w-full module text-[.6em] cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 border-white/70 active:border-white">
                SLIP
            </button>
        </main>
    );
}

function DeckButtons() {
    return (
        <div className="flex flex-col gap-1 w-20 h-full">
            <DeckButtonsPlayPause />
            <DeckButtonsCue />
            <DeckButtonsSync />
            <DeckButtonsSlip />
        </div>
    );
}

function DeckLoopPanel() {
    return (
        <main className="flex flex-col p-px w-20 h-full">
            <main className="grid grid-cols-2">
                <button className="module text-[.6em] py-0.5 cursor-pointer active:bg-[#020409]!">IN</button>
                <button className="module text-[.6em] py-0.5 cursor-pointer active:bg-[#020409]!">OUT</button>
            </main>
            <div className="module py-0.5 text-[.6em] text-center cursor-pointer active:bg-[#020409]!">
                RELOOP
            </div>
            <div className="module flex flex-1 cursor-pointer active:bg-[#020409]!">
                <b className="text-[.8em] m-auto">4</b>
            </div>
            <main className="grid grid-cols-2">
                <button className="module cursor-pointer active:bg-[#020409]! flex h-7">
                    <span className="material-symbols-outlined text-[1em]! m-auto">keyboard_arrow_left</span>
                </button>
                <button className="module cursor-pointer active:bg-[#020409]! flex h-7">
                    <span className="material-symbols-outlined text-[1em]! m-auto">keyboard_arrow_right</span>
                </button>
            </main>
        </main>
    );
}

function DeckLoadButton() {
    const [loading, setLoading] = useState<boolean>(false);
    const { selectedTrack } = useBrowser();
    const { data, setData } = useDeckContext();
    const { t } = useI18n();
    const notify = useNotify();
    const onClick = () => {
        if (!selectedTrack) return;
        setLoading(true);
        (async () => {
            try {
                const res = await invoke<DeckData>("load_deck", { deck: data.id, path: selectedTrack.path });
                setData((prev) => res ?? prev)
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            }
            setLoading(false);
        })();
    }

    return (
        <button className={`w-full module text-[.6em] cursor-pointer flex items-center justify-center h-6 border-t-2 ${(!loading && !!selectedTrack) ? "border-white/70 active:bg-[#020409]! active:border-white text-white" : "border-white/20 text-white/70"}`}
            onClick={onClick}
            disabled={loading || !selectedTrack}>
            {loading ? t("deck.loadingTrack") : t("deck.load")}
        </button>
    );
}

function DeckVinylFader() {
    return (
        <Fader progressive ticks={8} max={255} min={0} value={0} onChange={() => { }} className="m-0! h-full! max-h-full!" />
    );
}


function Deck({ deck }: { deck: number }) {
    const DEFAULT_DECK = {
        id: deck,
        playback: 0,
        playing: false,
        track: null
    } as DeckData;

    const [data, setData] = useState<DeckData>(DEFAULT_DECK);
    const order = deck % 2 == 0 ? "flex-row-reverse" : "flex-row";
    const norder = deck % 2 == 1 ? "flex-row-reverse" : "flex-row";

    useEffect(() => {
        (async () => {
            const deckData = await invoke<DeckData>("get_deck", { id: deck });
            setData(deckData);
        })();
    }, [deck]);

    return (
        <DeckContext.Provider value={{ data, setData }}>
            <main className={`flex h-full ${order}`}>
                <DeckPitchFader />
                <main className="flex-1 flex flex-col">
                    <DeckTopBar />
                    <DeckWaveform />
                    <div className="module-1">
                        <DeckHotCues />
                    </div>
                    <main className={`flex ${order}`}>
                        <main className={`flex-1 p-2 module flex items-center gap-2 ${norder}`}>
                            <DeckButtons />
                            <DeckLoopPanel />
                            <div className="flex flex-col gap-1 w-15 h-full items-center">
                                <main className="px-px pb-px w-full">
                                    <DeckLoadButton />
                                </main>
                                <div className="flex-1 flex flex-col gap-1">
                                    <b className="text-[.6em] text-gray-400 flex">VINYL</b>
                                    <div className="flex-1">
                                        <DeckVinylFader />
                                    </div>
                                </div>
                            </div>
                        </main>
                        <div className="module p-2">
                            <DeckJogWheel />
                        </div>
                    </main>
                </main>
            </main>
        </DeckContext.Provider>
    );
}

export default Deck;
