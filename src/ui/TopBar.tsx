import { NavSelect } from "@/components/NavSelect";
import { useConfig, config } from "@/config/ConfigContext";
import { isDeckCount } from "@/config/config";
import { invoke } from "@/tauri/invoke";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useFullscreen } from "@/hooks/useFullScreen";
import { useI18n } from "../i18n";
import { type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import { useMaximized } from "@/hooks/useMaximized";
import RekordboxSyncWindow from "@/config/RekordboxSyncWindow";
import ConfigWindow from "@/config/ConfigWindow";
import { useLighting } from "@/lighting/Context";

function TopBarCountDeckSelector() {
    const { t } = useI18n();
    const visibleDeckCount = config((config) => config.mixer.visibleDeckCount);
    const { updateConfig } = useConfig();
    const handle = (value: string) => {
        const nextValue = Number(value);
        if (!Number.isFinite(nextValue)) return;
        if (!isDeckCount(nextValue)) return;
        updateConfig({ mixer: { visibleDeckCount: nextValue } });
    };
    const selectedValue = String(visibleDeckCount);

    return (
        <NavSelect
            label={t("topbar.decks.label")}
            onValueChange={handle}
            value={selectedValue}
            data-tauri-drag-region="false"
            items={[
                { value: "2", content: t("topbar.decks.2"), selected: selectedValue === "2" },
                { value: "4", content: t("topbar.decks.4"), selected: selectedValue === "4" },
                { value: "6", content: t("topbar.decks.6"), selected: selectedValue === "6" },
            ]}
        />
    );
}

function TopBarModeSelector({ mode, setMode }: { mode: any, setMode: any }) {
    const { t } = useI18n();
    const modeButtons = useMemo(
        () => [
            { key: "dj" as const, label: t("topbar.mode.dj") },
            { key: "lighting" as const, label: t("topbar.mode.lighting") },
        ],
        [t],
    );
    return (
        <main className="flex flex-row module-1 h-full select-none">
            {modeButtons.map((btn, _) => {
                const active = btn.key === mode;
                return (
                    <div key={btn.key} className="w-[150px]">
                        <button
                            data-tauri-drag-region="false"
                            type="button"
                            onClick={() => setMode(btn.key)}
                            className={`no-drag bg-module border-0 border-t-2 text-sm px-4 cursor-pointer flex items-center justify-center h-full ${_ % 2 == 0 ? "float-end" : null} ${active
                                ? "border-emerald-400 text-emerald-200"
                                : "border-transparent text-gray-500 hover:text-gray-300"
                                }`}
                            style={{ WebkitAppRegion: "no-drag" }}
                        >
                            {btn.label}
                        </button>
                    </div>
                );
            })}
        </main>
    );
}

function TopBarAppTitle({ title, isMac, isWindows }: { title: string, isMac: boolean, isWindows: boolean }) {

    const showAppName = isWindows || (isMac && useFullscreen());

    return <h1 data-tauri-drag-region="false" className={`font-nunito text-sm text-gray-500 font-semibold transition-opacity duration-200 select-none ${showAppName ? "opacity-100" : "opacity-0"}`}>{title}</h1>;
}

function TopBarButtons({ isMac }: { isMac: boolean }) {
    if (isMac) return;
    const { t } = useI18n();
    const maximized = useMaximized();
    const snapOverlayTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

    const handleMinimize = async () => {
        try {
            await getCurrentWindow().minimize();
        } catch {
            // ignore
        }
    };

    const handleToggleMaximize = async () => {
        try {
            if (maximized) {
                await getCurrentWindow().unmaximize();
                return;
            }
            await getCurrentWindow().maximize();
        } catch {
            // ignore
        }
    };

    const handleClose = async () => {
        try {
            await getCurrentWindow().close();
        } catch {
            // ignore
        }
    };

    const handleSnapHover = () => {
        if (snapOverlayTimeout.current) clearTimeout(snapOverlayTimeout.current);
        snapOverlayTimeout.current = setTimeout(async () => {
            try {
                const win = getCurrentWindow();
                await win.setFocus();
                await invoke("plugin:decorum|show_snap_overlay");
            } catch {
                // ignore
            }
        }, 620);
    };

    const handleSnapHoverEnd = () => {
        if (snapOverlayTimeout.current) {
            clearTimeout(snapOverlayTimeout.current);
            snapOverlayTimeout.current = null;
        }
    };

    useEffect(() => {
        return () => {
            if (snapOverlayTimeout.current) {
                clearTimeout(snapOverlayTimeout.current);
                snapOverlayTimeout.current = null;
            }
        };
    }, []);

    return (
        <div className="flex h-full justify-end">
            {/* Minimize Window */}
            <button
                data-tauri-drag-region="false"
                type="button"
                onClick={handleMinimize}
                onMouseEnter={handleSnapHover}
                onMouseLeave={handleSnapHoverEnd}
                className="border-0 h-full w-12 flex items-center justify-center bg-transparent text-gray-400 hover:bg-[#31363c] hover:border-red-800"
                title={t("window.minimize")}
            >
                <span className={`material-symbols-outlined text-[1.2em]!`}>remove</span>
            </button>
            {/* Maximize / Restore */}
            <button
                data-tauri-drag-region="false"
                type="button"
                onClick={handleToggleMaximize}
                onMouseEnter={handleSnapHover}
                onMouseLeave={handleSnapHoverEnd}
                className="border-0 h-full w-12 flex items-center justify-center bg-transparent text-gray-400 hover:bg-[#31363c] hover:border-red-800"
            >
                <span className={`material-symbols-outlined text-[.8em]!`}>{maximized ? "collapse_content" : "crop_square"}</span>
            </button>
            {/* Close */}
            <button
                data-tauri-drag-region="false"
                type="button"
                onClick={handleClose}
                className="border-0 h-full w-12 flex items-center justify-center bg-transparent text-gray-400 hover:bg-[#E81123] hover:border-red-800"
                title={useMemo(() => { return t("window.close") }, [t])}
            >
                <span className="material-symbols-outlined text-[1.2em]!">close</span>
            </button>
        </div>
    );
}

function TopBar({ mode, setMode }: { mode: any, setMode: any }) {
    const { t } = useI18n();
    const isWindows = useMemo(() => /Windows/i.test(navigator.userAgent), []);
    const isMac = useMemo(() => /Mac/i.test(navigator.userAgent), []);
    const { rekordboxVersion } = useLighting();
    const [rekordboxConfigOpen, setRekordboxConfigOpen] = useState<boolean>(false);

    const onOpenRekordboxConfig = () => {
        setRekordboxConfigOpen(true);
    };

    const handleCloseRekordbox = () => {
        setRekordboxConfigOpen(false)
    }

    const [configOpen, setConfigOpen] = useState(false);

    const handleOpenConfig = () => {
        setConfigOpen(true);
    };

    const handleCloseConfig = () => {
        setConfigOpen(false);
    };

    const handleMouseDown = async (event: MouseEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        const target = event.target as HTMLElement | null;
        if (target?.closest?.('[data-tauri-drag-region="false"]')) return;
        event.preventDefault();
        try {
            await getCurrentWindow().startDragging();
        } catch {
            // ignore
        }
    };

    return (
        <>
            <div
                className="module-1 h-[27px] grid grid-cols-[1fr_auto_1fr] select-none drag-region"
                data-tauri-drag-region
                style={{ WebkitAppRegion: "drag" }}
                onMouseDown={handleMouseDown}
            >
                <div className="px-2 flex gap-2 items-center">
                    <TopBarAppTitle title={useMemo(() => { return t("app.name") }, [t])} isMac={isMac} isWindows={isWindows} />
                    <TopBarCountDeckSelector />
                    <button
                        data-tauri-drag-region="false"
                        type="button"
                        onClick={handleOpenConfig}
                        className="no-drag border-0 outline-0 bg-transparent appearance-none text-gray-600 hover:text-gray-400 font-bold text-[.8em] cursor-pointer relative top-px"
                        style={{ WebkitAppRegion: "no-drag" }}
                    >
                        {useMemo(() => { return t("topbar.config") }, [t])}
                    </button>
                    <button
                        data-tauri-drag-region="false"
                        type="button"
                        onClick={onOpenRekordboxConfig}
                        style={{ WebkitAppRegion: "no-drag" }}
                        className="no-drag bg-white/10 px-2 flex items-center h-full cursor-pointer hover:bg-white/20 gap-1"
                    >
                        <img src="./rekordbox.png" className="size-5" />
                        <span className={`text-[.7em] relative top-0.5 ${rekordboxVersion ? "text-green-400" : "text-red-500"}`}>{rekordboxVersion ? "CONNECTED" : "DISCONNECTED"}</span>
                    </button>
                </div>
                <TopBarModeSelector mode={mode} setMode={setMode} />
                <div>
                    <TopBarButtons isMac={isMac} />
                </div>
            </div>
            <ConfigWindow open={configOpen} onClose={handleCloseConfig} />
            <RekordboxSyncWindow open={rekordboxConfigOpen} onClose={handleCloseRekordbox} />
        </>
    );
}

export default TopBar;

