import { useEffect, useMemo, useRef, useState, type ChangeEvent, type MouseEvent } from "react";
import { useI18n } from "../../i18n";
import ConfigModal from "./ConfigModal";

export type ModeKey = "dj" | "lighting" | "video";

type TopBarProps = {
    visibleCount: number;
    onChangeVisibleCount: (count: number) => void;
    mode: ModeKey;
    onChangeMode: (mode: ModeKey) => void;
};

type WindowState = {
    isMaximized: boolean;
    isMinimized: boolean;
    isFullScreen: boolean;
};

function TopBar({ visibleCount, onChangeVisibleCount, mode, onChangeMode }: TopBarProps) {
    const { t } = useI18n();
    const [configOpen, setConfigOpen] = useState(false);
    const [configClosing, setConfigClosing] = useState(false);
    const handleDragMouseDown = (event: MouseEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        const target = event.target as HTMLElement | null;
        if (target?.closest("button, select, input, textarea, a, [data-no-drag='true']")) {
            return;
        }
        (window as any).nevealdj?.startDragging?.()?.catch?.((err: Error) => {
            console.warn("TopBar: failed to start dragging", err);
        });
    };
    const handleDragDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("button, select, input, textarea, a, [data-no-drag='true']")) {
            return;
        }
        handleToggleMaximize();
    };
    const handleDecksChange = (next: number | string) => {
        const parsed = Number(next);
        if (!Number.isFinite(parsed) || parsed <= 0) return;
        onChangeVisibleCount(parsed);
        (window as any).nevealdj?.setConfig?.({ mixer: { visibleDeckCount: parsed } })?.catch?.(
            (err: Error) => console.warn("TopBar: failed to persist deck count", err),
        );
    };

    const handleSelectChange = (event: ChangeEvent<HTMLSelectElement>) => {
        handleDecksChange(event.target.value);
    };

    const modeButtons = useMemo(
        () => [
            { key: "dj" as const, label: t("topbar.mode.dj") },
            { key: "lighting" as const, label: t("topbar.mode.lighting") },
        ],
        [t],
    );
    const isMac = useMemo(() => {
        if (typeof navigator === "undefined") return false;
        const platform = navigator.platform || "";
        return /mac/i.test(platform);
    }, []);
    const [windowState, setWindowState] = useState<WindowState>({
        isMaximized: false,
        isMinimized: false,
        isFullScreen: false,
    });
    const snapHoverTimer = useRef<number | null>(null);

    useEffect(() => {
        let unsub: (() => void) | null = null;
        (async () => {
            try {
                const state = await (window as any).nevealdj?.getWindowState?.();
                if (state) {
                    setWindowState({
                        isMaximized: Boolean(state.isMaximized),
                        isMinimized: Boolean(state.isMinimized),
                        isFullScreen: Boolean(state.isFullScreen),
                    });
                }
            } catch (err) {
                console.warn("TopBar: failed to read window state", err);
            }
        })();
        if ((window as any).nevealdj?.onWindowState) {
            unsub = (window as any).nevealdj.onWindowState((state: WindowState) => {
                setWindowState({
                    isMaximized: Boolean(state?.isMaximized),
                    isMinimized: Boolean(state?.isMinimized),
                    isFullScreen: Boolean(state?.isFullScreen),
                });
            });
        }
        return () => {
            if (unsub) unsub();
        };
    }, [isMac]);

    const handleMinimize = () => {
        if (isMac) return;
        (window as any).nevealdj?.minimizeWindow?.()?.catch?.((err: Error) => {
            console.warn("TopBar: failed to minimize window", err);
        });
    };

    const handleToggleMaximize = () => {
        if (isMac) return;
        const api = (window as any).nevealdj;
        const isZoomed = windowState.isMaximized || windowState.isFullScreen;
        const action = isZoomed ? api?.restoreWindow : api?.maximizeWindow;
        action?.()?.catch?.((err: Error) => {
            console.warn("TopBar: failed to toggle maximize", err);
        });
    };

    const handleClose = () => {
        if (isMac) return;
        (window as any).nevealdj?.closeWindow?.()?.catch?.((err: Error) => {
            console.warn("TopBar: failed to close window", err);
        });
    };

    const handleSnapHover = () => {
        if (snapHoverTimer.current !== null) return;
        snapHoverTimer.current = window.setTimeout(() => {
            snapHoverTimer.current = null;
            (window as any).nevealdj?.showSnapOverlay?.()?.catch?.((err: Error) => {
                console.warn("TopBar: failed to show snap overlay", err);
            });
        }, 400);
    };

    const handleSnapHoverEnd = () => {
        if (snapHoverTimer.current === null) return;
        window.clearTimeout(snapHoverTimer.current);
        snapHoverTimer.current = null;
    };

    const openConfig = () => {
        setConfigOpen(true);
    };

    const closeConfig = () => {
        if (configClosing) return;
        setConfigClosing(true);
        setConfigOpen(false);
        setTimeout(() => setConfigClosing(false), 0);
    };

    return (
        <>
            <div
                onMouseDown={handleDragMouseDown}
                onDoubleClick={handleDragDoubleClick}
                className="grid grid-cols-[1fr_auto_1fr] items-center module-1 ps-2 gap-3 h-[26px]"
            >
                <div className="flex gap-4 items-center">
                    {isMac ? (
                        <div className="flex items-center gap-2">
                            {windowState.isFullScreen ? null : <div className="w-[50px] h-full"></div>}
                            <h1 className="text-sm text-gray-500">{t("app.name")}</h1>
                        </div>
                    ) : (
                        <h1 className="text-sm text-gray-500">{t("app.name")}</h1>
                    )}
                    <label
                        data-no-drag="true"
                        htmlFor="topbar-decks"
                        className="text-sm text-gray-500 w-100px flex items-center justify-between gap-2 cursor-pointer"
                    >
                        <i className="pi pi-angle-left"></i>
                        <select
                            data-no-drag="true"
                            value={visibleCount}
                            onChange={handleSelectChange}
                            id="topbar-decks"
                            className="border-0 outline-0 bg-transparent appearance-none text-gray-400 font-bold text-xs cursor-pointer"
                        >
                            <option value="2">{t("topbar.decks.2")}</option>
                            <option value="4">{t("topbar.decks.4")}</option>
                            <option value="6">{t("topbar.decks.6")}</option>
                        </select>
                        <i className="pi pi-angle-right"></i>
                    </label>
                    <button
                        type="button"
                        onClick={openConfig}
                        className="border-0 outline-0 bg-transparent appearance-none text-gray-600 hover:text-gray-400 font-bold text-[.8em] cursor-pointer"
                        data-no-drag="true"
                    >
                        {t("topbar.config")}
                    </button>
                </div>
                <main className="flex flex-row module-1 h-full">
                    {modeButtons.map((btn) => {
                        const active = btn.key === mode;
                        return (
                            <button
                                data-no-drag="true"
                                key={btn.key}
                                type="button"
                                onClick={() => onChangeMode(btn.key)}
                                className={`module border-0 border-t-2  px-4 cursor-pointer flex items-center justify-center h-full ${active
                                    ? "border-emerald-400 text-emerald-200"
                                    : "border-transparent text-gray-500 hover:text-gray-300"
                                    }`}
                            >
                                {btn.label}
                            </button>
                        );
                    })}
                </main>
                {isMac ? null : (
                    <div className="flex h-full justify-end">
                        {/* Minimize Window */}
                        <button
                            data-no-drag="true"
                            type="button"
                            onClick={handleMinimize}
                            disabled={windowState.isMaximized || windowState.isFullScreen}
                            className="border-0 h-full w-12 flex items-center justify-center bg-transparent text-gray-400 hover:bg-gray-900 hover:border-red-800"
                            title={t("window.minimize")}
                        >
                            <i className="pi pi-minus text-[.8em] relative top-[1px] end-[1px]"></i>
                        </button>
                        {/* Maximize / Restore */}
                        <button
                            data-no-drag="true"
                            type="button"
                            onClick={handleToggleMaximize}
                            onMouseEnter={handleSnapHover}
                            onMouseLeave={handleSnapHoverEnd}
                            className="border-0 h-full w-12 flex items-center justify-center bg-transparent text-gray-400 hover:bg-gray-900 hover:border-red-800"
                            title={
                                windowState.isMaximized || windowState.isFullScreen
                                    ? t("window.restore")
                                    : t("window.maximize")
                            }
                        >
                            <i className={`pi ${(windowState.isMaximized || windowState.isFullScreen) ? "pi-window-minimize" : "pi-window-maximize"} text-[.8em] relative top-[1px] end-[1px]`}></i>
                        </button>
                        {/* Close */}
                        <button
                            data-no-drag="true"
                            type="button"
                            onClick={handleClose}
                            className="border-0 h-full w-12 flex items-center justify-center bg-transparent text-gray-400 hover:bg-[#E81123] hover:border-red-800"
                            title={t("window.close")}
                        >
                            <i className="pi pi-times text-[.8em] relative top-[1px] end-[1px]"></i>
                        </button>
                    </div>
                )}
            </div>
            <ConfigModal
                open={configOpen}
                onClose={closeConfig}
                onVisibleDecksChange={onChangeVisibleCount}
            />
        </>
    );
}

export default TopBar;
