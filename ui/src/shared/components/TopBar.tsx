import { useEffect, useMemo, useState, type ChangeEvent } from "react";

export type ModeKey = "dj" | "lighting" | "video";

type TopBarProps = {
    visibleCount: number;
    onChangeVisibleCount: (count: number) => void;
    mode: ModeKey;
    onChangeMode: (mode: ModeKey) => void;
};

const MODES: Array<{ key: ModeKey; label: string }> = [
    { key: "dj", label: "DJ Mode" },
    { key: "lighting", label: "Lighting Mode" },
];

type WindowState = {
    isMaximized: boolean;
    isMinimized: boolean;
    isFullScreen: boolean;
};

function TopBar({ visibleCount, onChangeVisibleCount, mode, onChangeMode }: TopBarProps) {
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

    const modeButtons = useMemo(() => MODES, []);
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
    }, []);

    const handleMinimize = () => {
        (window as any).nevealdj?.minimizeWindow?.()?.catch?.((err: Error) => {
            console.warn("TopBar: failed to minimize window", err);
        });
    };

    const handleToggleMaximize = () => {
        const api = (window as any).nevealdj;
        const isZoomed = windowState.isMaximized || windowState.isFullScreen;
        const action = isZoomed ? api?.restoreWindow : api?.maximizeWindow;
        action?.()?.catch?.((err: Error) => {
            console.warn("TopBar: failed to toggle maximize", err);
        });
    };

    const handleClose = () => {
        (window as any).nevealdj?.closeWindow?.()?.catch?.((err: Error) => {
            console.warn("TopBar: failed to close window", err);
        });
    };

    return (
        <div className="grid grid-cols-[1fr_auto_1fr] items-center module-1 px-2 gap-3 cursor-grab active:cursor-grabbing app-drag h-[26px]">
            <div className="flex gap-4 items-center">
                {isMac ? (
                    windowState.isFullScreen ? (
                        <h1 className="text-sm text-gray-500">NevealDJ</h1>
                    ) : (
                        <div className="w-[50px] h-full"></div>
                    )
                ) : (
                    <h1 className="text-sm text-gray-500">NevealDJ</h1>
                )}
                <label
                    htmlFor="topbar-decks"
                    className="text-sm text-gray-500 w-100px flex items-center justify-between gap-2 cursor-pointer app-no-drag"
                >
                    <i className="pi pi-angle-left"></i>
                    <select
                        value={visibleCount}
                        onChange={handleSelectChange}
                        id="topbar-decks"
                        className="border-0 outline-0 bg-transparent appearance-none text-gray-400 font-bold text-xs cursor-pointer app-no-drag"
                    >
                        <option value="2">2 Decks</option>
                        <option value="4">4 Decks</option>
                        <option value="6">6 Decks</option>
                    </select>
                    <i className="pi pi-angle-right"></i>
                </label>
            </div>
            <main className="flex flex-row module-1 h-full">
                {modeButtons.map((btn) => {
                    const active = btn.key === mode;
                    return (
                        <button
                            key={btn.key}
                            type="button"
                            onClick={() => onChangeMode(btn.key)}
                            className={`module border-0 border-t-2  px-4 cursor-pointer flex items-center justify-center h-full ${active
                                ? "border-emerald-400 text-emerald-200"
                                : "border-transparent text-gray-500 hover:text-gray-300"
                                } app-no-drag`}
                        >
                            {btn.label}
                        </button>
                    );
                })}
            </main>
            <div className="flex justify-end gap-1">
                {/* Settings */}
                <button
                    type="button"
                    className="border-gray-900 border-solid border rounded size-6 flex items-center justify-center bg-gray-950 hover:bg-gray-900 cursor-pointer app-no-drag"
                    title={"Settings"}
                >
                    <i className="pi pi-cog text-gray-800 text-[.8em]"></i>
                </button>
                {/* Minimize Window */}
                <button
                    type="button"
                    onClick={handleMinimize}
                    disabled={windowState.isMaximized || windowState.isFullScreen}
                    className="border-gray-900 border-solid border rounded size-6 flex items-center justify-center bg-gray-950 hover:bg-gray-900 cursor-pointer app-no-drag disabled:opacity-40 disabled:cursor-not-allowed"
                    title={"Minimize Window"}
                >
                    <i className="pi pi-minus text-gray-800 text-[.8em]"></i>
                </button>
                {/* Maximize / Restore */}
                <button
                    type="button"
                    onClick={handleToggleMaximize}
                    className="border-gray-900 border-solid border rounded size-6 flex items-center justify-center bg-gray-950 hover:bg-gray-900 cursor-pointer app-no-drag"
                    title={windowState.isMaximized || windowState.isFullScreen ? "Restore Window" : "Maximize Window"}
                >
                    <i
                        className={`pi ${(windowState.isMaximized || windowState.isFullScreen) ? "pi-window-minimize" : "pi-window-maximize"} text-gray-800 text-[.8em]`}
                    ></i>
                </button>
                {/* Close */}
                <button
                    type="button"
                    onClick={handleClose}
                    className="border-gray-900 border-solid border rounded size-6 flex items-center justify-center bg-gray-950 text-gray-800 hover:bg-red-950 hover:text-red-800 hover:border-red-800 cursor-pointer transition-colors app-no-drag"
                    title={"Close Window"}
                >
                    <i className="pi pi-times text-[.8em]"></i>
                </button>
            </div>
        </div>
    );
}

export default TopBar;
 
