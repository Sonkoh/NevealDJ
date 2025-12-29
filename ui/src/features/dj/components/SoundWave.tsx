import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
    DECK_TRACK_EVENT,
    type DeckTrackDetail,
    subscribeToDeckTrackChannel,
} from "../../../shared/utils/appEvents";

type DeckState = {
    id: number;
    volume: number;
    pitchPercent?: number;
    pitch_percent?: number;
    isPlaying: boolean;
    positionSeconds?: number;
    position_seconds?: number;
    loadedTrack?: string | null;
};

type TrackWaveform = {
    bins: Array<{
        min: number;
        max: number;
        rms: number;
        low: number;
        mid: number;
        high: number;
    }>;
    binDurationSeconds?: number;
};

type SoundWaveProps = {
    deckId: number | string;
};

const clampValue = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const PIXELS_PER_SECOND = 50; // fallback when BPM is unknown: 50 px por segundo
const PIXELS_PER_BEAT = 50; // escala fija: cada beat ocupa 50 px
const SCRATCH_SENSITIVITY = 0.6;
const WAVE_VIEWBOX_HEIGHT = 140;
const LOW_VISUAL_GAIN = 1;
const MID_VISUAL_GAIN = 0.6;
const HIGH_VISUAL_GAIN = 0.85;
const BEATS_PER_BAR = 4;

function SoundWave({ deckId }: SoundWaveProps) {
    const numericDeckId = Number(deckId);
    const [deckData, setDeckData] = useState<DeckState | null>(null);
    const [trackDuration, setTrackDuration] = useState<number | null>(null);
    const [trackWaveform, setTrackWaveform] = useState<TrackWaveform | null>(null);
    const lastTrackPathRef = useRef<string | null>(null);
    const [trackBpm, setTrackBpm] = useState<number | null>(null);
    const [beatOffsetSeconds, setBeatOffsetSeconds] = useState<number | null>(null);
    const [playbackPosition, setPlaybackPosition] = useState(0);
    const [isScratching, setIsScratching] = useState(false);
    const lastProgressTimestampRef = useRef<number | null>(null);
    const scratchStartXRef = useRef(0);
    const scratchStartPosRef = useRef(0);
    const wasPlayingRef = useRef(false);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [viewportWidth, setViewportWidth] = useState<number>(600);

    const getDeckPitchPercent = (state?: DeckState | null) => {
        if (!state || typeof state !== "object") return 0;
        const raw = (state as any).pitchPercent ?? (state as any).pitch_percent ?? 0;
        return typeof raw === "number" && Number.isFinite(raw) ? clampValue(raw, -100, 100) : 0;
    };

    const getDeckPositionSeconds = (state?: DeckState | null) => {
        if (!state || typeof state !== "object") {
            return null;
        }
        const raw = (state as any).positionSeconds ?? (state as any).position_seconds ?? null;
        if (typeof raw !== "number" || !Number.isFinite(raw)) {
            return null;
        }
        return Math.max(0, raw);
    };

    const currentPitchPercent = getDeckPitchPercent(deckData);
    // Ya está calculado pxPerSecond arriba para la wave

    const requestDeckState = async () => {
        try {
            const data = await (window as any).nevealdj?.getDeck?.(numericDeckId);
            return data ?? null;
        } catch (error) {
            console.error("SoundWave: failed to retrieve deck info", error);
            return null;
        }
    };

    const applyMetadata = (metadata: DeckTrackDetail | null | undefined) => {
        const incomingPath = metadata?.path ?? null;
        const previousPath = lastTrackPathRef.current;
        if (incomingPath !== previousPath) {
            lastTrackPathRef.current = incomingPath;
            setPlaybackPosition(0);
            lastProgressTimestampRef.current = null;
        }

        if (!metadata || metadata.path === null) {
            setTrackDuration(null);
            setTrackWaveform(null);
            setTrackBpm(null);
            setBeatOffsetSeconds(null);
            return;
        }
        if (typeof metadata.durationSeconds === "number" && Number.isFinite(metadata.durationSeconds)) {
            setTrackDuration(metadata.durationSeconds);
        } else if (metadata.durationSeconds === null) {
            setTrackDuration(null);
        }
        if (metadata.waveform && Array.isArray((metadata as any).waveform?.bins)) {
            setTrackWaveform(metadata.waveform as TrackWaveform);
        } else if (metadata.waveform === null) {
            setTrackWaveform(null);
        }
        if (typeof metadata.bpm === "number" && Number.isFinite(metadata.bpm) && metadata.bpm > 0) {
            setTrackBpm(metadata.bpm);
        } else if (metadata.bpm === null) {
            setTrackBpm(null);
        }
        if (
            typeof (metadata as any).beatOffsetSeconds === "number" &&
            Number.isFinite((metadata as any).beatOffsetSeconds)
        ) {
            setBeatOffsetSeconds((metadata as any).beatOffsetSeconds);
        } else if ((metadata as any).beatOffsetSeconds === null) {
            setBeatOffsetSeconds(null);
        }
    };

    useEffect(() => {
        let isMounted = true;
        const load = async () => {
            const data = await requestDeckState();
            if (isMounted && data) {
                setDeckData(data);
                const pos = getDeckPositionSeconds(data);
                if (pos !== null) {
                    setPlaybackPosition(pos);
                }
            }
        };
        load();

        let unsubscribe: (() => void) | undefined;
        if ((window as any).nevealdj?.subscribeToEngineState) {
            unsubscribe = (window as any).nevealdj.subscribeToEngineState((state: any) => {
                const updated = state?.decks?.find?.((deck: DeckState) => deck.id === Number(numericDeckId));
                if (updated) {
                    setDeckData(updated);
                    const pos = getDeckPositionSeconds(updated);
                    if (pos !== null) {
                        setPlaybackPosition(pos);
                        lastProgressTimestampRef.current = null;
                    }
                }
            });
        }

        return () => {
            isMounted = false;
            if (unsubscribe) {
                unsubscribe();
            }
        };
    }, [numericDeckId]);

    useEffect(() => {
        const api = (window as any).nevealdj;
        if (!api?.getDeckTrackMetadata) {
            return;
        }
        api
            .getDeckTrackMetadata(numericDeckId)
            .then((metadata: DeckTrackDetail | null) => {
                applyMetadata(metadata);
            })
            .catch((error: Error) => {
                console.warn("SoundWave: failed to load metadata", error);
            });
    }, [numericDeckId, deckData?.loadedTrack]);

    useEffect(() => {
        const handleTrackMetadata = (event: Event) => {
            const detail = (event as CustomEvent<DeckTrackDetail>).detail;
            if (!detail || detail.deckId !== numericDeckId) {
                return;
            }
            applyMetadata(detail);
        };

        const unsubscribeBroadcast = subscribeToDeckTrackChannel((detail) => {
            if (detail.deckId === numericDeckId) {
                applyMetadata(detail);
            }
        });

        if (typeof window !== "undefined") {
            window.addEventListener(DECK_TRACK_EVENT, handleTrackMetadata as EventListener);
        }

        return () => {
            if (typeof window !== "undefined") {
                window.removeEventListener(DECK_TRACK_EVENT, handleTrackMetadata as EventListener);
            }
            unsubscribeBroadcast();
        };
    }, [numericDeckId]);

    useEffect(() => {
        if (
            isScratching ||
            !deckData?.isPlaying ||
            typeof trackDuration !== "number" ||
            trackDuration <= 0
        ) {
            lastProgressTimestampRef.current = null;
            return;
        }
        let frame: number;
        const step = (timestamp: number) => {
            if (lastProgressTimestampRef.current === null) {
                lastProgressTimestampRef.current = timestamp;
            }
            const deltaSeconds = (timestamp - lastProgressTimestampRef.current) / 1000;
            lastProgressTimestampRef.current = timestamp;
            const multiplier = Number.isFinite(currentPitchPercent)
                ? 1 + currentPitchPercent / 100
                : 1;
            setPlaybackPosition((prev) => {
                const advanced = prev + deltaSeconds * multiplier;
                return Math.min(trackDuration, advanced);
            });
            frame = window.requestAnimationFrame(step);
        };
        frame = window.requestAnimationFrame(step);
        return () => {
            if (frame) {
                window.cancelAnimationFrame(frame);
            }
        };
    }, [deckData?.isPlaying, trackDuration, currentPitchPercent, isScratching]);

    const waveformProgress =
        typeof trackDuration === "number" && trackDuration > 0
            ? playbackPosition / trackDuration
            : 0;

    const baseBpm = trackBpm && Number.isFinite(trackBpm) ? trackBpm : null;
    const pxPerSecond = baseBpm && baseBpm > 0 ? (PIXELS_PER_BEAT * baseBpm) / 60 : PIXELS_PER_SECOND;

    const waveShape = useMemo(() => {
        if (!trackWaveform?.bins?.length) return null;
        const baseBins = trackWaveform.bins;

        // Oversample the base bins to render a smoother, more detailed shape
        const targetBins = Math.min(20000, Math.max(10000, Math.floor(baseBins.length * 8)));

        const bins =
            baseBins.length < 2 || targetBins <= baseBins.length
                ? baseBins
                : (() => {
                      const out: typeof baseBins = [];
                      for (let i = 0; i < targetBins; i++) {
                          const t = (i / (targetBins - 1)) * (baseBins.length - 1);
                          const idx = Math.floor(t);
                          const frac = t - idx;
                          const a = baseBins[idx];
                          const b = baseBins[Math.min(idx + 1, baseBins.length - 1)];
                          out.push({
                              min: a.min + (b.min - a.min) * frac,
                              max: a.max + (b.max - a.max) * frac,
                              rms: a.rms + (b.rms - a.rms) * frac,
                              low: a.low + (b.low - a.low) * frac,
                              mid: a.mid + (b.mid - a.mid) * frac,
                              high: a.high + (b.high - a.high) * frac,
                          });
                      }
                      return out;
                  })();

        const binCount = bins.length;
        const maxAmp =
            bins.reduce((acc, bin) => Math.max(acc, Math.abs(bin.min), Math.abs(bin.max)), 0) || 1e-6;
        const binDuration =
            typeof trackWaveform.binDurationSeconds === "number" && Number.isFinite(trackWaveform.binDurationSeconds)
                ? trackWaveform.binDurationSeconds
                : trackDuration && binCount > 0
                  ? trackDuration / binCount
                  : 0.01;
        const width = Math.max(binCount, 1) * binDuration * pxPerSecond;
        const halfHeight = WAVE_VIEWBOX_HEIGHT / 2;

        const shapeAmp = (value: number, curve = 0.7, floor = 0.01) => {
            const sign = Math.sign(value) || 1;
            const mag = Math.abs(value);
            if (mag <= floor) return 0;
            const norm = (mag - floor) / (1 - floor);
            const curved = Math.pow(norm, curve);
            return sign * curved;
        };

        const makePath = (getValue: (bin: (typeof bins)[number]) => number) => {
            const topPoints: string[] = [];
            const bottomPoints: string[] = [];
            for (let i = 0; i < binCount; i++) {
                const bin = bins[i];
                const norm = shapeAmp(getValue(bin), 0.85, 0.005);
                const x = i * binDuration * pxPerSecond;
                const topY = halfHeight - norm * halfHeight * 0.95;
                const bottomY = halfHeight + norm * halfHeight * 0.95;
                topPoints.push(`${x},${topY}`);
                bottomPoints.push(`${x},${bottomY}`);
            }
            const topPath = `M ${topPoints.join(" L ")}`;
            const bottomPath = `M ${bottomPoints.join(" L ")}`;
            bottomPoints.reverse();
            const fillPath = `M ${topPoints.join(" L ")} L ${bottomPoints.join(" L ")} Z`;
            return { fillPath, topPath, bottomPath };
        };

        const full = makePath((bin) => shapeAmp(bin.max / maxAmp, 0.7, 0.01));
        const low = makePath((bin) => bin.low * LOW_VISUAL_GAIN);
        const mid = makePath((bin) => bin.mid * MID_VISUAL_GAIN);
        const high = makePath((bin) => bin.high * HIGH_VISUAL_GAIN);

        const bandMagnitudes = {
            low: bins.reduce((acc, bin) => acc + Math.abs(bin.low * LOW_VISUAL_GAIN), 0) / binCount,
            mid: bins.reduce((acc, bin) => acc + Math.abs(bin.mid * MID_VISUAL_GAIN), 0) / binCount,
            high: bins.reduce((acc, bin) => acc + Math.abs(bin.high * HIGH_VISUAL_GAIN), 0) / binCount,
        };
        const bandOrder = (["low", "mid", "high"] as const).sort(
            (a, b) => bandMagnitudes[b] - bandMagnitudes[a],
        );

        return {
            viewWidth: width,
            durationSeconds: binCount * binDuration,
            full,
            bands: { low, mid, high },
            bandOrder,
            binDuration,
        };
    }, [trackWaveform, trackDuration, pxPerSecond]);

    const pausePlayback = useCallback(async () => {
        if (!deckData?.isPlaying) return;
        try {
            await (window as any).nevealdj?.toggleDeckPlayback?.(numericDeckId);
        } catch (error) {
            console.error("SoundWave: failed to pause deck for scratch", error);
        }
    }, [deckData?.isPlaying, numericDeckId]);

    const resumePlayback = useCallback(async () => {
        if (!wasPlayingRef.current) return;
        wasPlayingRef.current = false;
        try {
            await (window as any).nevealdj?.toggleDeckPlayback?.(numericDeckId);
        } catch (error) {
            console.error("SoundWave: failed to resume deck after scratch", error);
        }
    }, [numericDeckId]);

    const handleScratchStart = useCallback(
        (event: ReactPointerEvent<HTMLDivElement>) => {
            if ((window as any).__tempoDragging) return;
            if (typeof trackDuration !== "number" || trackDuration <= 0) return;
            scratchStartXRef.current = event.clientX;
            scratchStartPosRef.current = playbackPosition;
            wasPlayingRef.current = !!deckData?.isPlaying;
            lastProgressTimestampRef.current = null;
            setIsScratching(true);
            event.currentTarget.setPointerCapture?.(event.pointerId);
            event.preventDefault();
            if (wasPlayingRef.current) {
                pausePlayback();
            }
        },
        [deckData?.isPlaying, pausePlayback, playbackPosition, trackDuration],
    );

    const handleScratchMove = useCallback(
        (event: ReactPointerEvent<HTMLDivElement>) => {
            if (!isScratching || typeof trackDuration !== "number" || trackDuration <= 0) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const deltaX = event.clientX - scratchStartXRef.current;
            const deltaRatio = (-deltaX / rect.width) * SCRATCH_SENSITIVITY;
            const baseRatio = scratchStartPosRef.current / trackDuration;
            const nextRatio = clampValue(baseRatio + deltaRatio, 0, 1);
            const nextSeconds = nextRatio * trackDuration;
            setPlaybackPosition(nextSeconds);
            (window as any).nevealdj
                ?.setDeckPosition?.(numericDeckId, nextSeconds)
                ?.catch?.((error: Error) => {
                    console.error("SoundWave: failed to scratch seek deck", error);
                });
        },
        [isScratching, numericDeckId, trackDuration],
    );

    const handleScratchEnd = useCallback(() => {
        if (!isScratching) return;
        setIsScratching(false);
        resumePlayback();
    }, [isScratching, resumePlayback]);

    const clampedPlaybackPosition =
        typeof trackDuration === "number" && trackDuration > 0
            ? Math.min(playbackPosition, trackDuration)
            : playbackPosition;

    const timeToPx = useCallback((seconds: number) => seconds * pxPerSecond, [pxPerSecond]);

    const translationOffsetPx = timeToPx(clampedPlaybackPosition);
    const derivedBeatOffset = useMemo(() => {
        if (!trackWaveform?.bins?.length) return null;
        const bins = trackWaveform.bins;
        const binDuration =
            typeof trackWaveform.binDurationSeconds === "number" && Number.isFinite(trackWaveform.binDurationSeconds)
                ? trackWaveform.binDurationSeconds
                : trackDuration && trackWaveform.bins.length > 0
                  ? trackDuration / trackWaveform.bins.length
                  : null;
        if (!binDuration) return null;
        // find first significant energy rise
        const amplitudes = bins.map((b) => Math.max(Math.abs(b.min), Math.abs(b.max), b.rms));
        const maxAmp = Math.max(...amplitudes, 0);
        if (maxAmp <= 0) return null;
        const threshold = maxAmp * 0.25;
        const idx = amplitudes.findIndex((a) => a >= threshold);
        if (idx < 0) return null;
        return idx * binDuration;
    }, [trackWaveform, trackDuration]);
    const beatLines = useMemo(() => {
        const duration = trackDuration ?? waveShape?.durationSeconds ?? 0;
        const bpmForGrid = baseBpm;
        if (!bpmForGrid || bpmForGrid <= 0 || duration <= 0) return [];
        const secondsPerBeat = 60 / bpmForGrid;
        const startOffset = beatOffsetSeconds ?? derivedBeatOffset ?? 0;
        const lines: Array<{ x: number; isBar: boolean }> = [];

        // Primer compás (barra roja) en el primer beat >= 0
        const beatsToZero = Math.max(0, Math.ceil(-startOffset / secondsPerBeat));
        const firstBarIdx = Math.ceil(beatsToZero / BEATS_PER_BAR) * BEATS_PER_BAR;
        let idx = firstBarIdx;
        let time = startOffset + idx * secondsPerBeat;

        const maxTime = duration + secondsPerBeat * 16;
        while (time <= maxTime) {
            const isBar = idx % BEATS_PER_BAR === 0;
            const x = timeToPx(time);
            lines.push({ x, isBar });
            idx += 1;
            time = startOffset + idx * secondsPerBeat;
        }
        return lines;
    }, [
        baseBpm,
        beatOffsetSeconds,
        derivedBeatOffset,
        trackDuration,
        waveShape?.durationSeconds,
        timeToPx,
    ]);

    useEffect(() => {
        const updateWidth = () => {
            const w = containerRef.current?.clientWidth ?? 600;
            setViewportWidth(w);
        };
        updateWidth();
        window.addEventListener("resize", updateWidth);
        return () => window.removeEventListener("resize", updateWidth);
    }, []);

    return (
        <div className="module-1 py-2 px-3 relative overflow-hidden">
            <div className="absolute inset-y-0 left-1/2 w-px bg-white/60 pointer-events-none z-10" />
            <div ref={containerRef} className="relative h-12 overflow-hidden flex">
                <div
                    className="pointer-events-none relative"
                    style={{
                        width: waveShape ? waveShape.viewWidth : "100%",
                        transform: `translateX(${viewportWidth / 2 - translationOffsetPx}px)`,
                        transformOrigin: "left center",
                        transition:
                            deckData?.isPlaying && !isScratching ? "transform 40ms linear" : undefined,
                        willChange: "transform",
                    }}
                >
                    {waveShape ? (
                        <svg
                            viewBox={`0 0 ${waveShape.viewWidth} ${WAVE_VIEWBOX_HEIGHT}`}
                            preserveAspectRatio="none"
                            className="relative h-full bg-black"
                            style={{ width: waveShape.viewWidth }}
                        >
                            {beatLines.map((beat, idx) => (
                                <line
                                    key={`beat-${idx}`}
                                    x1={beat.x}
                                    x2={beat.x}
                                    y1={0}
                                    y2={WAVE_VIEWBOX_HEIGHT}
                                    stroke={beat.isBar ? "#ff4545" : "#9ca3af"}
                                    strokeWidth={beat.isBar ? 1.4 : 1}
                                    opacity={0.9}
                                />
                            ))}
                            <path d={waveShape.full.fillPath} fill="#0f172a" fillOpacity="0.28" />
                            {waveShape.bandOrder.map((key) => {
                                const palette: Record<typeof key, string> = {
                                    low: "#0ea5e9",
                                    mid: "#f59e0b",
                                    high: "#eab308",
                                } as const;
                                const bandOpacity: Record<typeof key, number> = {
                                    low: 0.9,
                                    mid: 0.85,
                                    high: 0.8,
                                };
                                return (
                                    <path
                                        key={key}
                                        d={waveShape.bands[key].fillPath}
                                        fill={palette[key]}
                                        fillOpacity={bandOpacity[key]}
                                    />
                                );
                            })}
                        </svg>
                    ) : (
                        <div className="h-full w-full bg-[#0b0f15]" />
                    )}
                </div>
                <div
                    className="absolute inset-0 cursor-grab active:cursor-grabbing"
                    onPointerDown={handleScratchStart}
                    onPointerMove={(e) => {
                        if (e.buttons === 1) handleScratchMove(e);
                    }}
                    onPointerUp={handleScratchEnd}
                    onPointerCancel={handleScratchEnd}
                    onPointerLeave={handleScratchEnd}
                />
            </div>
        </div>
    );
}

export default SoundWave;
