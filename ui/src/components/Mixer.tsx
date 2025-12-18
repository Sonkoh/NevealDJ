import { PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { Knob } from "primereact/knob";
import {
    FILE_SELECTED_EVENT,
    dispatchAppError,
    dispatchDeckTrackMetadata,
    type FileSelectedDetail,
} from "../utils/appEvents";

type DeckState = {
    id: number;
    volume: number;
    pitchPercent: number;
    eq_low_db?: number;
    eq_mid_db?: number;
    eq_high_db?: number;
    meterPeak?: number;
    meterRms?: number;
    isPlaying?: boolean;
    loadedTrack?: string | null;
};

type MixerFaderProps = {
    deck: DeckState;
    onVolumeChange: (deckId: number, volume: number) => void;
    onLoadTrack: (deckId: number) => void;
    canLoad: boolean;
    isLoadingTrack: boolean;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const sortDecks = (list?: DeckState[] | null) =>
    Array.isArray(list) ? [...list].sort((a, b) => a.id - b.id) : [];

const toEqValue = (value?: number | null) => {
    if (typeof value !== "number" || !Number.isFinite(value)) return 0;
    return Math.round(clamp(value, -15, 15));
};

const getDeckEq = (deck: DeckState) => ({
    low: toEqValue((deck as any).eqLowDb),
    mid: toEqValue((deck as any).eqMidDb),
    high: toEqValue((deck as any).eqHighDb),
});

const getLevelFromDeck = (deck: DeckState) => {
    if (!deck.isPlaying) return 0;
    const peak = typeof deck.meterPeak === "number" ? deck.meterPeak : null;
    const rms = typeof deck.meterRms === "number" ? deck.meterRms : null;
    const candidate = peak ?? rms ?? deck.volume ?? 0;
    return clamp(candidate, 0, 1);
};

type LevelMeterProps = { level: number };

const LevelMeter = ({ level }: LevelMeterProps) => {
    const clamped = clamp(level, 0, 1);
    const segments = 20;
    const active = Math.round(clamped * segments);
    const colors = [
        "#22c55e", "#22c55e", "#22c55e", "#22c55e",
        "#22c55e", "#16a34a", "#16a34a", "#16a34a",
        "#84cc16", "#a3e635", "#eab308", "#eab308",
        "#f59e0b", "#f97316", "#f97316", "#f97316",
        "#fb923c", "#facc15", "#f97316", "#ef4444",
        "#ef4444", "#b91c1c", "#991b1b", "#7f1d1d",
    ];

    return (
        <div className="flex flex-col justify-end rounded-sm bg-gray-900/80 px-[2px] py-[3px] h-full transform-[rotate(180deg)]">
            {Array.from({ length: segments }, (_, idx) => {
                const filled = idx < active;
                const color = colors[idx] ?? "#22c55e";
                return (
                    <div
                        key={idx}
                        className="w-[4px] h-[4px] mb-[2px] last:mb-0 rounded-[1px]"
                        style={{
                            backgroundColor: filled ? color : "#1f2937",
                            opacity: filled ? 1 : 0.35,
                        }}
                    />
                );
            })}
        </div>
    );
};

function MixerFader({ deck, onVolumeChange, onLoadTrack, canLoad, isLoadingTrack }: MixerFaderProps) {
    const { t } = useI18n();
    const trackRef = useRef<HTMLDivElement | null>(null);

    const updateFromPointer = (clientY: number) => {
        const track = trackRef.current;
        if (!track) return;
        const rect = track.getBoundingClientRect();
        const relativeY = clamp(clientY - rect.top, 0, rect.height);
        const percent = 1 - relativeY / rect.height;
        onVolumeChange(deck.id, clamp(percent, 0, 1));
    };

    const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        updateFromPointer(event.clientY);

        const handleMove = (moveEvent: PointerEvent) => {
            moveEvent.preventDefault();
            updateFromPointer(moveEvent.clientY);
        };

        const handleUp = () => {
            window.removeEventListener("pointermove", handleMove);
            window.removeEventListener("pointerup", handleUp);
        };

        window.addEventListener("pointermove", handleMove);
        window.addEventListener("pointerup", handleUp);
    };

    const safeVolume = clamp(deck.volume ?? 0, 0, 1);
    const meterLevel = getLevelFromDeck(deck);
    const faderTop = `${(1 - safeVolume) * 100}%`;

    const initialEq = getDeckEq(deck);
    const [eqLow, setEqLow] = useState(initialEq.low);
    const [eqMid, setEqMid] = useState(initialEq.mid);
    const [eqHigh, setEqHigh] = useState(initialEq.high);

    const eqUpdateTimerRef = useRef<number | null>(null);
    const scheduleEqUpdate = useCallback(
        (low: number, mid: number, high: number) => {
            if (eqUpdateTimerRef.current !== null) {
                window.clearTimeout(eqUpdateTimerRef.current);
            }
            const api = (window as any).nevealdj;
            eqUpdateTimerRef.current = window.setTimeout(() => {
                eqUpdateTimerRef.current = null;
                api?.setDeckEq?.(deck.id, low, mid, high)?.catch?.(() => { /* ignore */ });
            }, 60);
        },
        [deck.id],
    );

    useEffect(() => {
        const next = getDeckEq(deck);
        setEqLow(next.low);
        setEqMid(next.mid);
        setEqHigh(next.high);
    }, [deck]);

    return (
        <div className="flex flex-col items-center gap-0.5 px-px py-2 w-16 min-h-0 select-none">
            <button
                type="button"
                className={`border-0 module py-1 w-full text-[.7em] font-bold rounded-xs text-gray-200 mb-2 ${canLoad ? "cursor-pointer" : "cursor-not-allowed opacity-50 text-gray-500"
                    }`}
                onClick={() => canLoad && onLoadTrack(deck.id)}
                disabled={!canLoad}
                aria-disabled={!canLoad}
            >
                {isLoadingTrack ? t("mixer.loadingTrack") : t("mixer.load")}
            </button>
            <div className="flex">
                <LevelMeter level={meterLevel} />
                <div className="flex flex-col gap-1 ps-1 pe-3">
                    <div>
                        <Knob
                            value={eqHigh}
                            onChange={async (e) => {
                                const next = clamp(e.value, -15, 15);
                                setEqHigh(next);
                                scheduleEqUpdate(eqLow, eqMid, next);
                            }}

                            min={-15}
                            max={15}
                            step={1}

                            showValue={false}
                            size={24}
                            strokeWidth={12}
                            valueColor="#fff"
                            rangeColor="var(--color-gray-700)"
                            className="cursor-grab active:cursor-grabbing"
                        />
                        <p className="text-center text-gray-500 text-[.6em] font-bold leading-[.8em]">HIGH</p>
                    </div>
                    <div>
                        <Knob
                            value={eqMid}
                            onChange={(e) => {
                                const next = clamp(e.value, -15, 15);
                                setEqMid(next);
                                scheduleEqUpdate(eqLow, next, eqHigh);
                            }}

                            min={-15}
                            max={15}
                            step={1}

                            showValue={false}
                            size={24}
                            strokeWidth={12}
                            valueColor="#fff"
                            rangeColor="var(--color-gray-700)"
                            className="cursor-grab active:cursor-grabbing"
                        />
                        <p className="text-center text-gray-500 text-[.6em] font-bold leading-[.8em]">MID</p>
                    </div>
                    <div>
                        <Knob
                            value={eqLow}
                            onChange={(e) => {
                                const next = clamp(e.value, -15, 15);
                                setEqLow(next);
                                scheduleEqUpdate(next, eqMid, eqHigh);
                            }}

                            min={-15}
                            max={15}
                            step={1}

                            showValue={false}
                            size={24}
                            strokeWidth={12}
                            valueColor="#fff"
                            rangeColor="var(--color-gray-700)"
                            className="cursor-grab active:cursor-grabbing"
                        />
                        <p className="text-center text-gray-500 text-[.6em] font-bold leading-[.8em]">LOW</p>
                    </div>
                </div>
            </div>
            <div
                ref={trackRef}
                className="relative flex-1 max-h-[50px] w-6 my-3 cursor-grab active:cursor-grabbing"
                onPointerDown={handlePointerDown}
            >
                <div className="absolute inset-x-1/2 -translate-x-1/2 h-full w-[2px] bg-gray-700" />
                <div className="absolute inset-0 flex flex-col items-center justify-between pointer-events-none">
                    {[...Array(3)].map((_, idx) => (
                        <div
                            key={idx}
                            className={`h-px w-6 bg-gray-500`}
                        />
                    ))}
                </div>
                <div
                    className="absolute left-1/2 w-6 h-2 bg-white rounded-xs shadow-lg -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10"
                    style={{ top: faderTop }}
                    title={`${Math.round(safeVolume * 100)}%`}
                />
            </div>
        </div>
    );
}

type MixerProps = {
    visibleDeckCount?: number;
    onVisibleDeckCountChange?: (count: number) => void;
};

function Mixer({ visibleDeckCount: visibleProp, onVisibleDeckCountChange }: MixerProps) {
    const { t } = useI18n();
    const [decks, setDecks] = useState<DeckState[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [visibleDeckCount, setVisibleDeckCount] = useState<number>(visibleProp ?? 2);
    const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
    const [loadingDeckId, setLoadingDeckId] = useState<number | null>(null);

    useEffect(() => {
        if (typeof visibleProp === "number" && Number.isFinite(visibleProp) && visibleProp > 0) {
            setVisibleDeckCount(visibleProp);
        }
    }, [visibleProp]);

    useEffect(() => {
        let isMounted = true;

        const loadDecks = async () => {
            try {
                const response = await (window as any).nevealdj?.getDecks?.();
                if (isMounted) {
                    setDecks(sortDecks(response ?? []));
                }
            } catch (err) {
                console.error("Mixer: failed to load decks", err);
                if (isMounted) {
                    dispatchAppError(t("errors.mixerLoad"), "Mixer");
                }
            } finally {
                if (isMounted) {
                    setIsLoading(false);
                }
            }
        };

        loadDecks();

        const loadConfig = async () => {
            if (typeof visibleProp === "number") {
                // controlado externamente
                return;
            }
            const api = (window as any).nevealdj;
            if (!api?.getConfig) {
                return;
            }
            try {
                const config = await api.getConfig();
                if (!isMounted) {
                    return;
                }
                const requested = Number(config?.mixer?.visibleDeckCount);
                if (Number.isFinite(requested) && requested > 0) {
                    const next = Math.floor(requested);
                    setVisibleDeckCount(next);
                    onVisibleDeckCountChange?.(next);
                }
            } catch (err) {
                console.warn("Mixer: failed to load config", err);
            }
        };

        loadConfig();

        let unsubscribe: (() => void) | undefined;
        if ((window as any).nevealdj?.subscribeToEngineState) {
            unsubscribe = (window as any).nevealdj.subscribeToEngineState((state: any) => {
                if (!isMounted) {
                    return;
                }
                if (Array.isArray(state?.decks)) {
                    setDecks(sortDecks(state.decks));
                }
            });
        }

        const handleFileSelection = (event: Event) => {
            const detail = (event as CustomEvent<FileSelectedDetail>).detail;
            if (!isMounted) {
                return;
            }
            setSelectedFilePath(detail?.path ?? null);
        };

        if (typeof window !== "undefined") {
            window.addEventListener(FILE_SELECTED_EVENT, handleFileSelection as EventListener);
        }

        return () => {
            isMounted = false;
            if (unsubscribe) {
                unsubscribe();
            }
            if (typeof window !== "undefined") {
                window.removeEventListener(FILE_SELECTED_EVENT, handleFileSelection as EventListener);
            }
        };
    }, [t, visibleProp, onVisibleDeckCountChange]);

    const handleVolumeChange = useCallback((deckId: number, volume: number) => {
        setDecks((prev) =>
            prev.map((deck) => (deck.id === deckId ? { ...deck, volume } : deck)),
        );

        const api = (window as any).nevealdj;
        if (!api?.setDeckVolume) {
            return;
        }

        api
            .setDeckVolume(deckId, volume)
            .catch((err: Error) => {
                console.error("Mixer: failed to set volume", err);
                dispatchAppError(t("errors.updateVolume"), "Mixer");
            });
    }, [t]);

    const extractFileName = (pathValue: string) => {
        const normalized = pathValue.replace(/\\/g, "/");
        const segments = normalized.split("/");
        return segments.pop() || normalized;
    };

    const handleLoadTrack = useCallback(
        async (deckId: number) => {
            if (!selectedFilePath) {
                return;
            }
            const api = (window as any).nevealdj;
            if (!api?.loadDeck) {
                dispatchAppError(t("errors.deckLoader"), "Mixer");
                return;
            }
            setLoadingDeckId(deckId);
            try {
                await api.loadDeck(deckId, selectedFilePath);
                let metadata: any = null;
                if (typeof api?.getTrackMetadata === "function") {
                    try {
                        metadata = await api.getTrackMetadata(selectedFilePath);
                    } catch (metadataErr) {
                        console.warn("Mixer: failed to fetch metadata", metadataErr);
                    }
                }

                dispatchDeckTrackMetadata({
                    deckId,
                    title: metadata?.title ?? extractFileName(selectedFilePath),
                    artist: metadata?.artist ?? null,
                    bpm: metadata?.bpm ?? null,
                    durationSeconds: metadata?.durationSeconds ?? null,
                    path: selectedFilePath,
                });
            } catch (err) {
                console.error("Mixer: failed to load track", err);
                dispatchAppError(t("errors.trackLoad"), "Mixer");
            } finally {
                setLoadingDeckId((current) => (current === deckId ? null : current));
            }
        },
        [selectedFilePath, t],
    );

    const decksToRender = decks.slice(0, visibleDeckCount);
    const orderedDecks = [...decksToRender].sort((a, b) => {
        const aOdd = a.id % 2 !== 0;
        const bOdd = b.id % 2 !== 0;
        if (aOdd && bOdd) return b.id - a.id; // impares en descendente (3 antes que 1)
        if (!aOdd && !bOdd) return a.id - b.id; // pares en ascendente (2 antes que 4)
        return aOdd ? -1 : 1;
    });
    const hasDecks = decksToRender.length > 0;
    const hasSelectedTrack = Boolean(selectedFilePath);

    return (
        <div className="module-1 h-full flex flex-col">
            <div className="flex-1 overflow-x-auto">
                <div
                    className={`flex h-full ${hasDecks ? "min-w-max" : "items-center justify-center"
                        }`}
                >
                    {isLoading ? (
                        <></>
                    ) : hasDecks ? (
                        orderedDecks.map((deck) => (
                            <MixerFader
                                key={deck.id}
                                deck={deck}
                                onVolumeChange={handleVolumeChange}
                                onLoadTrack={handleLoadTrack}
                                canLoad={hasSelectedTrack && loadingDeckId !== deck.id}
                                isLoadingTrack={loadingDeckId === deck.id}
                            />
                        ))
                    ) : (
                        <span className="text-sm text-gray-400">{t("mixer.noDecks")}</span>
                    )}
                </div>
            </div>
        </div>
    );
}

export default Mixer;
