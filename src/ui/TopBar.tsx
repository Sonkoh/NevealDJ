import NavSelect from "@/components/NavSelect";
import { useConfig, useConfigValue } from "@/config/ConfigContext";
import { isDeckCount } from "@/config/config";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useFullscreen } from "@/hooks/useFullScreen";
import { useI18n } from "../i18n";
import { type MouseEvent, useEffect, useMemo, useState } from "react";

function TopBarCountDeckSelector() {
    const { t } = useI18n();
    const visibleDeckCount = useConfigValue((config) => config.mixer.visibleDeckCount);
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
            label="Decks"
            onValueChange={handle}
            value={selectedValue}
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
                    <button
                        data-tauri-drag-region="false"
                        key={btn.key}
                        type="button"
                        onClick={() => setMode(btn.key)}
                        className={`no-drag module border-0 border-t-2 text-sm px-4 cursor-pointer flex items-center justify-center h-full ${active
                            ? "border-emerald-400 text-emerald-200"
                            : "border-transparent text-gray-500 hover:text-gray-300"
                            }`}
                        style={{ ["-webkit-app-region" as any]: "no-drag" }}
                    >
                        {btn.label}
                    </button>
                );
            })}
        </main>
    );
}

function TopBarAppTitle({ title, isMac, isWindows }: { title: string, isMac: boolean, isWindows: boolean }) {

    const showAppName = isWindows || (isMac && useFullscreen());

    return <h1 className={`font-nunito text-sm text-gray-500 font-semibold transition-opacity duration-200 select-none ${showAppName ? "opacity-100" : "opacity-0"}`}>{title}</h1>;
}

function TopBarButtons({ isMac }: { isMac: boolean }) {
    if (isMac) return;
    const { t } = useI18n();

    const handleMinimize = () => {

    };

    const handleToggleMaximize = () => {

    };

    const handleClose = () => {

    };

    return (
        <div className="flex h-full justify-end">
            {/* Minimize Window */}
            {/* <button
                data-no-drag="true"
                type="button"
                onClick={handleMinimize}
                disabled={windowState.isMaximized || windowState.isFullScreen}
                className="border-0 h-full w-12 flex items-center justify-center bg-transparent text-gray-400 hover:bg-gray-900 hover:border-red-800"
                title={t("window.minimize")}
            >
                <i className="pi pi-minus text-[.8em] relative top-[1px] end-[1px]"></i>
            </button> */}
            {/* Maximize / Restore */}
            {/* <button
                data-no-drag="true"
                type="button"
                onClick={handleToggleMaximize}
                onMouseEnter={handleSnapHover}
                onMouseLeave={handleSnapHoverEnd}
                className="border-0 h-full w-12 flex items-center justify-center bg-transparent text-gray-400 hover:bg-gray-900 hover:border-red-800"
                title={
                    useFullscreen()
                        ? t("window.restore")
                        : t("window.maximize")
                }
            >
                <i className={`pi ${(windowState.isMaximized || windowState.isFullScreen) ? "pi-window-minimize" : "pi-window-maximize"} text-[.8em] relative top-[1px] end-[1px]`}></i>
            </button> */}
            {/* Close */}
            <button
                data-no-drag="true"
                type="button"
                onClick={handleClose}
                className="border-0 h-full w-12 flex items-center justify-center bg-transparent text-gray-400 hover:bg-[#E81123] hover:border-red-800"
                title={useMemo(() => { return t("window.close") }, [t])}
            >
                <span className="material-symbols-outlined">close</span>
            </button>
        </div>
    );
}

function TopBar({ mode, setMode }: { mode: any, setMode: any }) {
    const { t } = useI18n();
    const isWindows = useMemo(() => /Windows/i.test(navigator.userAgent), []);
    const isMac = useMemo(() => /Mac/i.test(navigator.userAgent), []);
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
        <div
            className="module-1 h-[27px] grid grid-cols-[1fr_auto_1fr] select-none drag-region"
            data-tauri-drag-region
            style={{ ["-webkit-app-region" as any]: "drag" }}
            onMouseDown={handleMouseDown}
        >
            <div className="px-2 flex gap-2 items-center">
                <TopBarAppTitle title={useMemo(() => { return t("app.name") }, [t])} isMac={isMac} isWindows={isWindows} />
                <TopBarCountDeckSelector />
                <button
                    data-tauri-drag-region="false"
                    className="no-drag border-0 outline-0 bg-transparent appearance-none text-gray-600 hover:text-gray-400 font-bold text-[.8em] cursor-pointer"
                    style={{ ["-webkit-app-region" as any]: "no-drag" }}
                >
                    {useMemo(() => { return t("topbar.config") }, [t])}
                </button>
            </div>
            <TopBarModeSelector mode={mode} setMode={setMode} />
            <div>
                <TopBarButtons isMac={isMac} />
            </div>
        </div>
    );
}

export default TopBar;
