import {
    useState,
    useRef,
    MouseEvent,
    useEffect,
    PointerEvent as ReactPointerEvent,
    useCallback,
} from "react";
import Icon from "../../../shared/components/Icon";
import Waveform from "./Waveform";
import expandWindow from "../hooks/ExpandWindow";
import { useI18n } from "../../../i18n";
import {
    DECK_TRACK_EVENT,
    type DeckTrackDetail,
    subscribeToDeckTrackChannel,
} from "../../../shared/utils/appEvents";

type DeckProps = {
    id: string | number;
    disableExpand?: boolean;
};

type DeckState = {
    id: number;
    volume: number;
    pitchPercent: number;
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

function Deck({ id, disableExpand = false }: DeckProps) {
    const { t } = useI18n();
    const deckElement = useRef<HTMLElement>(null);
    const [deckData, setDeckData] = useState<DeckState | null>(null);
    const [pitch, setPitch] = useState<number>(0);
    const [trackTitle, setTrackTitle] = useState<string>(() => t("deck.noTrack"));
    const [trackArtist, setTrackArtist] = useState<string | null>(null);
    const [trackBpm, setTrackBpm] = useState<number | null>(null);
    const [trackDuration, setTrackDuration] = useState<number | null>(null);
    const [trackWaveform, setTrackWaveform] = useState<TrackWaveform | null>(null);
    const [isPitchDragging, setIsPitchDragging] = useState(false);
    const pendingPitchRef = useRef<number | null>(null);
    const isSendingPitchRef = useRef(false);
    const desiredPitchRef = useRef<number | null>(null);
    const faderTrackRef = useRef<HTMLDivElement>(null);
    const titleScrollContainerRef = useRef<HTMLDivElement>(null);
    const titleContentRef = useRef<HTMLHeadingElement>(null);
    const titleScrollAnimationRef = useRef<number | null>(null);
    const titleScrollIntervalRef = useRef<number | null>(null);
    const [playbackPosition, setPlaybackPosition] = useState(0);
    const lastProgressTimestampRef = useRef<number | null>(null);
    const handleTitleMouseEnter = useCallback(() => {
        const node = titleContentRef.current;
        if (!node) return;
        if (titleScrollIntervalRef.current !== null) {
            window.clearInterval(titleScrollIntervalRef.current);
        }
        titleScrollIntervalRef.current = window.setInterval(() => {
            if (!titleContentRef.current) return;
            const el = titleContentRef.current;
            const reachedEnd =
                Math.ceil(el.scrollLeft + el.clientWidth) >= el.scrollWidth;
            if (reachedEnd) {
                if (titleScrollIntervalRef.current !== null) {
                    window.clearInterval(titleScrollIntervalRef.current);
                    titleScrollIntervalRef.current = null;
                }
                return;
            }
            el.scrollLeft += 1;
        }, 50);
    }, []);
    const handleTitleMouseLeave = useCallback(() => {
        if (titleScrollIntervalRef.current !== null) {
            window.clearInterval(titleScrollIntervalRef.current);
            titleScrollIntervalRef.current = null;
        }
        if (!titleContentRef.current) return;
        titleContentRef.current.scrollLeft = 0;
    }, []);
    const pitchTicks = Array.from({ length: 21 }, (_, idx) => idx);
    const centerTickIndex = Math.floor(pitchTicks.length / 2);
    const [isTitleOverflowing, setIsTitleOverflowing] = useState(false);
    const normalizedArtist = trackArtist?.trim();
    const showArtist = Boolean(
        normalizedArtist &&
        normalizedArtist.toLowerCase() !== t("browser.unknownArtist").toLowerCase(),
    );
    const deckId = Number(id);

    const requestDeckState = async () => {
        try {
            const data = await (window as any).nevealdj?.getDeck?.(deckId);
            return data ?? null;
        } catch (error) {
            console.error("failed to retrieve deck info", error);
            return null;
        }
    };

    useEffect(() => {
        let isMounted = true;
        const load = async () => {
            const data = await requestDeckState();
            if (isMounted) {
                setDeckData(data);
            }
        };
        load();

        let unsubscribe: (() => void) | undefined;
        if ((window as any).nevealdj?.subscribeToEngineState) {
            unsubscribe = (window as any).nevealdj.subscribeToEngineState((state: any) => {
                const updated = state?.decks?.find?.((deck: DeckState) => deck.id === Number(deckId));
                if (updated) {
                    setDeckData(updated);
                }
            });
        }

        return () => {
            isMounted = false;
            if (unsubscribe) {
                unsubscribe();
            }
            if (titleScrollIntervalRef.current !== null) {
                window.clearInterval(titleScrollIntervalRef.current);
                titleScrollIntervalRef.current = null;
            }
        };
    }, [deckId]);

    const applyMetadata = (metadata: DeckTrackDetail | null | undefined) => {
        if (!metadata) {
            return;
        }
        if (metadata.title) {
            setTrackTitle(metadata.title);
        }
        if (typeof metadata.artist !== "undefined") {
            setTrackArtist(metadata.artist);
        }
        if (typeof metadata.bpm !== "undefined") {
            setTrackBpm(
                typeof metadata.bpm === "number" && Number.isFinite(metadata.bpm)
                    ? metadata.bpm
                    : null,
            );
        }
        if (typeof metadata.durationSeconds !== "undefined") {
            setTrackDuration(
                typeof metadata.durationSeconds === "number" &&
                    Number.isFinite(metadata.durationSeconds)
                    ? metadata.durationSeconds
                    : null,
            );
        }
        if (metadata.waveform && Array.isArray((metadata as any).waveform?.bins)) {
            setTrackWaveform(metadata.waveform as TrackWaveform);
        }
    };

    useEffect(() => {
        const api = (window as any).nevealdj;
        if (deckData?.loadedTrack) {
            setTrackTitle("");
            setTrackArtist(null);
            setTrackBpm(null);
            setTrackDuration(null);
            setTrackWaveform(null);
            if (api?.getDeckTrackMetadata) {
                api
                    .getDeckTrackMetadata(deckId)
                    .then((metadata: DeckTrackDetail | null) => {
                        applyMetadata(metadata);
                    })
                    .catch((error: Error) => {
                        console.warn("deck: failed to refresh metadata", error);
                    });
            }
        } else {
            setTrackTitle(t("deck.noTrack"));
            setTrackArtist(null);
            setTrackBpm(null);
            setTrackDuration(null);
            setTrackWaveform(null);
        }
    }, [deckData?.loadedTrack, deckId, t]);

    useEffect(() => {
        const handleTrackMetadata = (event: Event) => {
            const detail = (event as CustomEvent<DeckTrackDetail>).detail;
            if (!detail || detail.deckId !== deckId) {
                return;
            }
            applyMetadata(detail);
        };

        const unsubscribeBroadcast = subscribeToDeckTrackChannel((detail) => {
            if (detail.deckId === deckId) {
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
    }, [deckId]);

    useEffect(() => {
        const api = (window as any).nevealdj;
        if (!api?.getDeckTrackMetadata) {
            return;
        }
        let isMounted = true;
        api
            .getDeckTrackMetadata(deckId)
            .then((metadata: DeckTrackDetail | null) => {
                if (!isMounted || !metadata) {
                    return;
                }
                if (metadata.title) {
                    setTrackTitle(metadata.title);
                }
                if (typeof metadata.artist !== "undefined") {
                    setTrackArtist(metadata.artist);
                }
                if (typeof metadata.bpm !== "undefined") {
                    setTrackBpm(
                        typeof metadata.bpm === "number" && Number.isFinite(metadata.bpm)
                            ? metadata.bpm
                            : null,
                    );
                }
                if (typeof metadata.durationSeconds !== "undefined") {
                    setTrackDuration(
                        typeof metadata.durationSeconds === "number" &&
                            Number.isFinite(metadata.durationSeconds)
                            ? metadata.durationSeconds
                            : null,
                    );
                }
            })
            .catch((error: Error) => {
                console.warn("deck: failed to load metadata", error);
            });
        return () => {
            isMounted = false;
        };
    }, [deckId]);

    const clampValue = (value: number, min: number, max: number) =>
        Math.min(max, Math.max(min, value));
    const pitchCurve = 2;
    const TITLE_SCROLL_SPEED_PX_PER_SEC = 10;
    const sliderToPitch = (sliderValue: number) => {
        // sliderValue: -1000..1000 => representa -100%..100%
        const normalized = Math.abs(sliderValue) / 1000;
        const curved = Math.pow(normalized, pitchCurve);
        const finalValue = Math.sign(sliderValue) * curved * 100;
        const snapped = Math.round(finalValue * 100) / 100; // centésimas, siempre pasa por .00
        return clampValue(snapped, -100, 100);
    };
    const pitchToSlider = (pitchValue: number) => {
        const normalized = Math.abs(pitchValue) / 100;
        const curved = Math.pow(normalized, 1 / pitchCurve);
        const sliderValue = Math.sign(pitchValue) * curved * 1000;
        const snapped = Math.round(sliderValue); // pasos de 0.1%
        return clampValue(snapped, -1000, 1000);
    };

    const updateTitleOverflow = useCallback(() => {
        const container = titleScrollContainerRef.current;
        if (!container) {
            setIsTitleOverflowing(false);
            return;
        }
        const needsScroll = container.scrollWidth - container.clientWidth > 1;
        setIsTitleOverflowing(needsScroll);
    }, []);

    const calculateAdjustedBpm = (baseBpm?: number | null, percent?: number | null) => {
        if (typeof baseBpm !== "number" || !Number.isFinite(baseBpm) || baseBpm <= 0) {
            return null;
        }
        if (typeof percent !== "number" || !Number.isFinite(percent)) {
            return Number(baseBpm);
        }
        const adjusted = baseBpm * (1 + percent / 100);
        if (!Number.isFinite(adjusted)) return null;
        return adjusted > 0 ? adjusted : 0;
    };

    const formatPlatterBpmParts = (value?: number | null): { main: string; decimals: string | null } => {
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
            return { main: "", decimals: null };
        }
        const formatted = value.toFixed(2);
        const [whole, decimals] = formatted.split(".");
        return {
            main: whole,
            decimals: decimals ? `.${decimals}` : null,
        };
    };

    const getDeckPitchPercent = () => {
        if (deckData && typeof deckData === "object") {
            const raw =
                (deckData as any).pitchPercent ?? (deckData as any).pitch_percent ?? null;
            if (typeof raw === "number" && Number.isFinite(raw)) {
                return clampValue(raw, -100, 100);
            }
        }
        return sliderToPitch(pitch);
    };

    const getDeckPositionSeconds = (state?: DeckState | null) => {
        if (!state || typeof state !== "object") {
            return null;
        }
        const raw =
            (state as any).positionSeconds ??
            (state as any).position_seconds ??
            null;
        if (typeof raw !== "number" || !Number.isFinite(raw)) {
            return null;
        }
        return Math.max(0, raw);
    };

    const deckPositionSeconds = getDeckPositionSeconds(deckData);

    const handleExpand = (event: MouseEvent<HTMLButtonElement>) => {
        if (disableExpand) {
            return;
        }

        expandWindow(deckElement.current, id, {
            x: event.nativeEvent.screenX,
            y: event.nativeEvent.screenY,
        });
    };

    const handlePlaybackToggle = async () => {
        try {
            const updated = await (window as any).nevealdj?.toggleDeckPlayback?.(deckId);
            if (updated) {
                setDeckData(updated);
            }
        } catch (error) {
            console.error("failed to toggle playback", error);
        }
    };

    const handleClearDeck = async () => {
        try {
            const updated = await (window as any).nevealdj?.clearDeck?.(deckId);
            if (updated) {
                setDeckData(updated);
                setTrackTitle(t("deck.noTrack"));
                setTrackArtist(null);
                setTrackBpm(null);
                setTrackDuration(null);
                // Notificar para que SoundWave se borre
                dispatchDeckTrackMetadata({
                    deckId,
                    title: t("deck.noTrack"),
                    artist: null,
                    bpm: null,
                    durationSeconds: null,
                    path: null,
                    waveform: null as any,
                });
            }
        } catch (error) {
            console.error("failed to clear deck", error);
        }
    };

    useEffect(() => {
        const rawPitch =
            deckData && typeof deckData === "object"
                ? (deckData as any).pitchPercent ?? (deckData as any).pitch_percent
                : null;
        if (typeof rawPitch !== "number" || !Number.isFinite(rawPitch)) {
            return;
        }

        if (
            isPitchDragging &&
            desiredPitchRef.current !== null &&
            Math.abs(rawPitch - desiredPitchRef.current) > 0.5
        ) {
            return;
        }

        if (isPitchDragging && desiredPitchRef.current !== null) {
            desiredPitchRef.current = null;
            setIsPitchDragging(false);
        }

        setPitch(Math.round(rawPitch * 100) / 100);
    }, [deckData, isPitchDragging]);

    useEffect(() => {
        if (!deckData?.loadedTrack) {
            setPlaybackPosition(0);
            lastProgressTimestampRef.current = null;
            return;
        }
        const nextPosition = deckPositionSeconds ?? 0;
        setPlaybackPosition(nextPosition);
        lastProgressTimestampRef.current = null;
    }, [deckData?.loadedTrack, deckPositionSeconds]);

    useEffect(() => {
        const handleResize = () => updateTitleOverflow();
        updateTitleOverflow();
        if (typeof window !== "undefined") {
            window.addEventListener("resize", handleResize);
            return () => {
                window.removeEventListener("resize", handleResize);
            };
        }
        return;
    }, [updateTitleOverflow]);

    useEffect(() => {
        const container = titleScrollContainerRef.current;
        if (container) {
            container.scrollLeft = 0;
        }
        if (typeof window === "undefined") {
            updateTitleOverflow();
            return;
        }
        const frame = window.requestAnimationFrame(() => updateTitleOverflow());
        return () => {
            window.cancelAnimationFrame(frame);
        };
    }, [trackTitle, normalizedArtist, showArtist, updateTitleOverflow]);

    useEffect(() => {
        const container = titleScrollContainerRef.current;
        if (!container || typeof window === "undefined") {
            return;
        }
        if (!isTitleOverflowing) {
            container.scrollLeft = 0;
            if (titleScrollAnimationRef.current !== null) {
                window.cancelAnimationFrame(titleScrollAnimationRef.current);
                titleScrollAnimationRef.current = null;
            }
            return;
        }
        container.scrollLeft = 0;
        let lastTimestamp: number | null = null;
        const speedPerMs = TITLE_SCROLL_SPEED_PX_PER_SEC / 1000;

        const step = (timestamp: number) => {
            const node = titleScrollContainerRef.current;
            if (!node) {
                return;
            }
            if (lastTimestamp === null) {
                lastTimestamp = timestamp;
            }
            const delta = timestamp - lastTimestamp;
            lastTimestamp = timestamp;
            node.scrollLeft += delta * speedPerMs;
            if (node.scrollLeft + node.clientWidth >= node.scrollWidth) {
                node.scrollLeft = 0;
                lastTimestamp = null;
            }
            titleScrollAnimationRef.current = window.requestAnimationFrame(step);
        };

        titleScrollAnimationRef.current = window.requestAnimationFrame(step);

        return () => {
            if (titleScrollAnimationRef.current !== null) {
                window.cancelAnimationFrame(titleScrollAnimationRef.current);
                titleScrollAnimationRef.current = null;
            }
        };
    }, [isTitleOverflowing, trackTitle, normalizedArtist, showArtist, TITLE_SCROLL_SPEED_PX_PER_SEC]);

    const flushPitchQueue = useCallback(async function flush() {
        if (isSendingPitchRef.current) {
            return;
        }
        if (pendingPitchRef.current === null) {
            return;
        }
        const value = pendingPitchRef.current;
        pendingPitchRef.current = null;
        isSendingPitchRef.current = true;
        try {
            await (window as any).nevealdj?.setDeckPitch?.(deckId, value);
        } catch (error) {
            console.error("failed to update deck pitch", error);
        } finally {
            isSendingPitchRef.current = false;
            if (pendingPitchRef.current !== null) {
                flush();
            }
        }
    }, [deckId]);

    const applyPitchChange = (value: number) => {
        const sliderValue = clampValue(value, -1000, 1000);
        const targetPitch = sliderToPitch(sliderValue);
        setPitch(targetPitch);
        setDeckData((prev) => {
            if (!prev) {
                return prev;
            }
            return {
                ...prev,
                pitchPercent: targetPitch,
                pitch_percent: targetPitch,
            };
        });
        desiredPitchRef.current = targetPitch;
        pendingPitchRef.current = targetPitch;
        flushPitchQueue();
    };

    const updatePitchFromPointer = (clientY: number) => {
        const track = faderTrackRef.current;
        if (!track) return;
        const rect = track.getBoundingClientRect();
        const relativeY = clampValue(clientY - rect.top, 0, rect.height);
        const percent = 1 - relativeY / rect.height;
        const sliderValue = Math.round(percent * 2000 - 1000); // -1000..1000 (0.1% pasos)
        applyPitchChange(sliderValue);
    };

    const handlePitchPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        (window as any).__tempoDragging = true;
        setIsPitchDragging(true);
        updatePitchFromPointer(event.clientY);

        const handleMove = (moveEvent: PointerEvent) => {
            moveEvent.preventDefault();
            updatePitchFromPointer(moveEvent.clientY);
        };

        const handleUp = () => {
            window.removeEventListener("pointermove", handleMove);
            window.removeEventListener("pointerup", handleUp);
            if (desiredPitchRef.current === null) {
                setIsPitchDragging(false);
            }
            (window as any).__tempoDragging = false;
        };

        window.addEventListener("pointermove", handleMove);
        window.addEventListener("pointerup", handleUp);
    };
    const faderPositionPercent = ((100 - pitch) / 200) * 100;
    const formatDuration = (seconds?: number | null) => {
        if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
            return "--:--";
        }
        const totalSeconds = Math.floor(seconds);
        const mins = Math.floor(totalSeconds / 60)
            .toString()
            .padStart(2, "0");
        const secs = (totalSeconds % 60).toString().padStart(2, "0");
        return `${mins}:${secs}`;
    };

    const formatBpm = (value?: number | null) => {
        if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
            return "--";
        }
        const fixed = value.toFixed(2);
        return fixed.endsWith(".00") ? value.toFixed(0) : fixed;
    };

    const formatChrono = (seconds?: number | null): { main: string; decimals: string | null } => {
        if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
            return { main: "--:--", decimals: null };
        }
        const totalSeconds = Math.max(0, seconds);
        const wholeSeconds = Math.floor(totalSeconds);
        const mins = Math.floor(wholeSeconds / 60)
            .toString()
            .padStart(2, "0");
        const secs = (wholeSeconds % 60).toString().padStart(2, "0");
        const hundredths = Math.floor((totalSeconds - wholeSeconds) * 100)
            .toString()
            .padStart(2, "0");
        return {
            main: `${mins}:${secs}`,
            decimals: `.${hundredths}`,
        };
    };

    const durationLabel = formatDuration(trackDuration);
    const bpmLabel = formatBpm(trackBpm);
    const currentPitchPercent = getDeckPitchPercent();
    const adjustedBpm = calculateAdjustedBpm(trackBpm, currentPitchPercent);
    const platterBpmParts = formatPlatterBpmParts(adjustedBpm);
    const safePlaybackPosition = Number.isFinite(playbackPosition)
        ? Math.max(0, playbackPosition)
        : 0;
    const clampedPlaybackPosition =
        typeof trackDuration === "number" && trackDuration > 0
            ? clampValue(safePlaybackPosition, 0, trackDuration)
            : safePlaybackPosition;
    const remainingSeconds =
        typeof trackDuration === "number" && trackDuration > 0
            ? Math.max(trackDuration - clampedPlaybackPosition, 0)
            : null;
    const remainingPrefix = remainingSeconds !== null ? "-" : "";
    const elapsedDisplay = formatChrono(clampedPlaybackPosition);
    const remainingDisplay = formatChrono(remainingSeconds);

    useEffect(() => {
        if (!deckData?.isPlaying) {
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
                if (typeof trackDuration === "number" && trackDuration > 0) {
                    return Math.min(trackDuration, advanced);
                }
                return Math.max(0, advanced);
            });
            frame = window.requestAnimationFrame(step);
        };
        frame = window.requestAnimationFrame(step);
        return () => {
            if (frame) {
                window.cancelAnimationFrame(frame);
            }
        };
    }, [deckData?.isPlaying, trackDuration, currentPitchPercent]);

    const waveformProgress =
        typeof trackDuration === "number" && trackDuration > 0
            ? clampedPlaybackPosition / trackDuration
            : 0;

    return (
        <main className={(parseInt(id.toString())) % 2 == 1 ? 'flex-row-reverse w-full' : 'flex-row w-full'} ref={deckElement}>
            <main className="w-full">
                <main className="flex-row">
                    <div className={`module-1 size-12 min-w-12 p-1 ${disableExpand ? '' : 'group'}`}>
                        <button
                            className={`flex flex-col items-center justify-center module-1 w-full h-full font-sans p-1 ${disableExpand ? 'border-2' : 'cursor-pointer'}`}
                            onClick={handleExpand}
                        >
                            <span className={`text-[8px] font-bold ${disableExpand ? '' : 'group-hover:hidden'}`}>
                                DECK
                            </span>
                            <div className={`text-[1.4em] leading-[.9] ${disableExpand ? '' : 'group-hover:hidden'}`}>
                                {id}
                            </div>
                            {!disableExpand && (
                                <Icon name="open_in_full" className="w-4 h-4 hidden group-hover:block" aria-hidden />
                            )}
                        </button>
                    </div>
                    <div className="module-1 w-full h-12 py-1 px-2 flex items-center justify-between gap-2 flex-1 min-w-0">
                        <div className="flex-1 min-w-0">
                            <div
                                className="grid overflow-hidden min-w-0"
                                ref={titleScrollContainerRef}
                            >
                                <h1
                                    ref={titleContentRef}
                                    onMouseEnter={handleTitleMouseEnter}
                                    onMouseLeave={handleTitleMouseLeave}
                                    className="font-600 text-[.8em] me-0 whitespace-nowrap w-auto max-w-full overflow-x-scroll scrollbar-hide"
                                >
                                    {trackTitle || t("deck.noTrack")}
                                    {showArtist && (
                                        <span className="text-[.85em] text-gray-400 font-normal">
                                            {" "}
                                            - <span className="text-gray-300">{normalizedArtist}</span>
                                        </span>
                                    )}
                                </h1>
                            </div>
                            <div className="flex justify-between">
                                <p className="text-[.9em] font-boblackld text-orange-200">
                                    {durationLabel} {bpmLabel}
                                    <span className="text-[.8em]"> {t("deck.bpmLabel")}</span>
                                </p>
                                <p>
                                    <span className="text-gray-400">
                                        {remainingPrefix}
                                        {remainingDisplay.main}
                                        {remainingDisplay.decimals && (
                                            <span className="text-[.8em]">{remainingDisplay.decimals}</span>
                                        )}
                                    </span>{" "}
                                    <span className="text-gray-500">
                                        {elapsedDisplay.main}
                                        {elapsedDisplay.decimals && (
                                            <span className="text-[.8em]">{elapsedDisplay.decimals}</span>
                                        )}
                                    </span>
                                </p>
                            </div>
                        </div>
                    </div>
                    {deckData?.loadedTrack ? (
                        <button
                            className="border-0 module size-12 min-w-12 cursor-pointer active:bg-[#020409]"
                            onClick={handleClearDeck}
                        >
                            <Icon name="eject_solid" className="size-6 text-gray-500" aria-hidden />
                        </button>
                    ) : (
                        <></>
                    )}
                </main>
                <Waveform
                    waveform={trackWaveform}
                    progressRatio={waveformProgress}
                    onSeek={(ratio) => {
                        if (typeof trackDuration !== "number" || trackDuration <= 0) {
                            return;
                        }
                        const clamped = clampValue(ratio, 0, 1);
                        const targetSeconds = clamped * trackDuration;
                        setPlaybackPosition(targetSeconds);
                        (window as any).nevealdj
                            ?.setDeckPosition?.(deckId, targetSeconds)
                            ?.catch?.((error: Error) => {
                                console.error("failed to seek deck", error);
                            });
                    }}
                />

                <main className="flex-row">
                    {["A", "B", "C", "D", "E", "F", "G", "H"].map((hotCue) => (
                        <div key={hotCue} className="module-1 flex-1 cursor-pointer px-2 pt-2 active:bg-[#0e1116]">
                            <div className="h-px w-full bg-white/40"></div>
                            <div className="py-1 text-[.8em]">{hotCue}</div>
                        </div>
                    ))}
                </main>
                <main className={(parseInt(id.toString())) % 2 == 1 ? 'flex-row-reverse' : 'flex-row'}>

                    <div className="module flex p-2">
                        <div className="flex flex-col justify-end relative z-10 gap-1">
                            <button className="rounded-full border bg-transparent size-5 flex items-center justify-center cursor-pointer">
                                <b className="text-[.5em]">{t("deck.cue")}</b>
                            </button>
                            <button className="rounded-full border bg-transparent size-5 flex items-center justify-center cursor-pointer" onClick={handlePlaybackToggle}>
                                <Icon name={deckData?.isPlaying ? "stop_solid" : "play_solid"} className="size-4 text-white" />
                            </button>
                        </div>
                        <div className="pt-6 pb-6 px-4">
                            <div className="absolute size-[150px]">
                                <svg className="relative -left-6.25 -top-6.25"
                                    viewBox="0 0 100 100"
                                    xmlns="http://www.w3.org/2000/svg"
                                >
                                    <path fill="transparent"
                                        id="circlePath"
                                        d="M 10, 50 a 40,40 0 1,1 80,0 40,40 0 1,1 -80,0"
                                    />
                                    <path fill="transparent"
                                        id="circlePathReverse"
                                        d="M 10, 50 a 40,40 0 1,0 80,0 40,40 0 1,0 -80,0"
                                    />
                                    <text className="text-[.4em]"
                                        textAnchor="middle"
                                        dominantBaseline="middle">
                                        <textPath href="#circlePath" fill="#999" startOffset='25%'>
                                            {t("deck.platter.topText")}
                                        </textPath>
                                    </text>
                                    <text className="text-[.4em]"
                                        textAnchor="middle"
                                        dominantBaseline="middle">
                                        <textPath href="#circlePathReverse" fill="#999" startOffset='25%'>
                                            {t("deck.platter.bottomText")}
                                        </textPath>
                                    </text>
                                </svg>
                            </div>
                            <div className="module-1 rounded-full shadow-lg">
                                <div className="absolute size-[70px] flex rounded-full m-[15px] border-2 border-gray-800">
                                    <div className="relative m-auto">
                                        {platterBpmParts.main ? (
                                            <>
                                                <div className="font-sans font-bold tracking-[-1px] text-white">
                                                    <span className="text-[1.1em]">{platterBpmParts.main}</span>
                                                    <span className="text-[0.8em] leading-none">
                                                        {platterBpmParts.decimals}
                                                    </span>
                                                </div>
                                                <p className={(pitch != 0 ? "text-red-800" : "text-gray-400") + " text-[.7em] -mt-0.5 text-center"}>{`${(pitch >= 0 ? "+" : "")}${pitch}%`} <span className="text-[.6em] -ml-0.5 text-gray-400">{t("deck.pitchTemp")}</span></p></>
                                        ) : ""}
                                    </div>
                                </div>
                                <div className="col-start-1 row-start-1 size-[100px] rounded-full border-9 border-white mask-conic-from-95% mask-conic-to-95% cursor-grab active:cursor-grabbing">
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="module h-full w-full">

                    </div>
                </main>
            </main>
            <div className="module flex flex-col items-center py-2 w-15 select-none">
                <div
                    ref={faderTrackRef}
                    className="relative flex-1 w-6 my-2 cursor-grab active:cursor-grabbing"
                    onPointerDown={handlePitchPointerDown}
                >
                    <div className="absolute inset-x-1/2 -translate-x-1/2 h-full w-0.5 bg-gray-700" />
                    <div className="absolute inset-0 flex flex-col items-center justify-between pointer-events-none">
                        {pitchTicks.map((_, idx) => {
                            const isCenter = idx === centerTickIndex;
                            const isMajor = idx % 5 === 0;
                            const width = isCenter ? "w-6" : isMajor ? "w-4" : "w-2";
                            const color = isCenter ? "bg-white" : "bg-gray-500";
                            return <div key={idx} className={`h-px ${width} ${color}`} />;
                        })}
                    </div>
                    <div
                        className="absolute left-1/2 w-6 h-2 bg-white rounded-xs shadow-lg -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10"
                        style={{ top: `${faderPositionPercent}%` }}
                    />
                </div>
                <b className="text-[.6em] text-gray-500">{t("deck.tempo")}</b>
            </div>

        </main>

    );
}

export default Deck;
