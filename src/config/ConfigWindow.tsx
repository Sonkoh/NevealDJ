import DraggableWindow from "@/components/DraggableWindow";
import { useI18n } from "@/i18n";
import { useEffect, useMemo, useState } from "react";
import { NavSelect } from "@/components/NavSelect";
import { config, useConfig } from "./ConfigContext";
import type { AppConfig } from "./config";

type ConfigWindowProps = {
    open: boolean;
    onClose: () => void;
};

type ConfigTabId = "general" | "audio" | "shortcuts";
type LocaleStrings = Record<string, string>;
type LocaleModule = {
    default?: LocaleStrings;
} & LocaleStrings;

const localeModules = import.meta.glob("../locales/*.json", { eager: true });

const WINDOW_WIDTH = 250;
const WINDOW_HEIGHT = 320;

export default function ConfigWindow({ open, onClose }: ConfigWindowProps) {
    const { t } = useI18n();
    const { updateConfig } = useConfig();
    const selectedLanguage = config((current) => current.language);
    const [activeTab, setActiveTab] = useState<ConfigTabId>("general");
    const title = t("topbar.config");

    const tabs = useMemo(
        () => [
            { id: "general" as const, label: t("config.tabs.general", "General"), icon: "settings" },
            { id: "audio" as const, label: t("config.tabs.audio", "Audio"), icon: "settings_input_component" },
            { id: "shortcuts" as const, label: t("config.tabs.shortcuts", "Shortcuts"), icon: "keyboard" },
        ],
        [t],
    );

    const localeItems = useMemo(() => {
        const items = Object.entries(localeModules)
            .map(([path, mod]) => {
                const filename = path.split("/").pop() ?? "";
                const code = filename.replace(".json", "");
                const data = (mod as LocaleModule).default ?? (mod as LocaleStrings);
                const label = data.language || code.toUpperCase();
                return { value: code, content: label };
            })
            .filter((item) => item.value.length > 0)
            .sort((a, b) => a.content.localeCompare(b.content));
        return items;
    }, []);

    const localeValues = useMemo(
        () => new Set(localeItems.map((item) => item.value)),
        [localeItems],
    );

    const handleLanguageChange = (value: string) => {
        if (!localeValues.has(value)) return;
        updateConfig({ language: value as AppConfig["language"] });
    };

    useEffect(() => {
        if (open) setActiveTab("general");
    }, [open]);

    return (
        <DraggableWindow
            open={open}
            onClose={onClose}
            title={title}
            width={WINDOW_WIDTH}
            height={WINDOW_HEIGHT}
            initialPosition={{ y: 52 }}
            closeAriaLabel={t("window.close")}
            contentClassName="flex flex-col"
        >
            <main className="flex flex-row pb-px">
                {tabs.map((tab) => {
                    const active = tab.id === activeTab;
                    return (
                        <button
                            key={tab.id}
                            className={`module-1 flex-1 px-1.5 pt-1.5 active:bg-[#0e1116]! text-left cursor-pointer`}
                            onClick={() => setActiveTab(tab.id)}
                        >
                            <div className={`h-px w-full ${active ? "bg-emerald-500" : "bg-white/50"}`}></div>
                            <div className="pt-0.5 pb-1 text-[.8em] flex items-center gap-1">
                                <span className="relative top-px font-bold">{tab.label}</span>
                            </div>
                        </button>
                    );
                })}
            </main>
            <div className="p-1.5 module flex-1">
                {activeTab === "general" ? (
                    <div className="grid gap-1.5 text-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-gray-400">{t("config.general.language", "Language")}</span>
                            <NavSelect
                                label={t("config.general.language", "Language")}
                                value={selectedLanguage}
                                onValueChange={handleLanguageChange}
                                items={localeItems}
                            />
                        </div>
                    </div>
                ) : null}
            </div>
        </DraggableWindow>
    );
}
