import NavSelect from "@/components/NavSelect";
import { useConfig, useConfigValue } from "@/config/ConfigContext";
import { isDeckCount } from "@/config/config";
import { useI18n } from "../i18n";
import { useMemo } from "react";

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
        <main className="flex flex-row module-1 h-full">
            {modeButtons.map((btn, _) => {
                const active = btn.key === mode;
                return (
                    <div className="w-[125px]">
                        <button
                            data-no-drag="true"
                            key={btn.key}
                            type="button"
                            onClick={() => setMode(btn.key)}
                            className={`module border-0 border-t-2 text-sm px-4 cursor-pointer flex items-center justify-center h-full ${_ == 0 ? "float-end" : ""} ${active
                                ? "border-emerald-400 text-emerald-200"
                                : "border-transparent text-gray-500 hover:text-gray-300"
                                }`}
                        >
                            {btn.label}
                        </button>
                    </div>
                );
            })}
        </main>
    );
}

function TopBar({ mode, setMode }: { mode: any, setMode: any }) {
    const { t } = useI18n();

    return (
        <div className="module-1 h-[25px] grid grid-cols-[1fr_auto_1fr]">
            <div className="px-2 flex gap-2 items-center">
                <h1 className="text-sm text-gray-500 font-semibold">{t("app.name")}</h1>
                <TopBarCountDeckSelector />
                <button className="border-0 outline-0 bg-transparent appearance-none text-gray-600 hover:text-gray-400 font-bold text-[.8em] cursor-pointer">{t("topbar.config")}</button>
            </div>
            <TopBarModeSelector mode={mode} setMode={setMode} />
            <div>

            </div>
        </div>
    );
}

export default TopBar;
