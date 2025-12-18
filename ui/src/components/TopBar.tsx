import { useMemo, type ChangeEvent } from "react";
import Icon from "./Icon";

export type ModeKey = "dj" | "lighting" | "video";

type TopBarProps = {
    visibleCount: number;
    onChangeVisibleCount: (count: number) => void;
    mode: ModeKey;
    onChangeMode: (mode: ModeKey) => void;
};

const MODES: Array<{ key: ModeKey; label: string; icon: "mixer" | "lighting" | "video" }> = [
    { key: "dj", label: "DJ Mode", icon: "mixer" },
    { key: "lighting", label: "Lighting Mode", icon: "lighting" },
];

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

    return (
        <div className="grid grid-cols-[1fr_auto_1fr] items-center module px-2 py-1 gap-3">
            <div className="flex gap-4 items-center">
                <h1 className="text-sm text-gray-500">NevealDJ</h1>
                <label
                    htmlFor="topbar-decks"
                    className="text-sm text-gray-500 w-100px flex items-center justify-between gap-2 cursor-pointer"
                >
                    <i className="pi pi-angle-left"></i>
                    <select
                        value={visibleCount}
                        onChange={handleSelectChange}
                        id="topbar-decks"
                        className="border-0 outline-0 bg-transparent appearance-none text-gray-400 font-bold text-xs cursor-pointer"
                    >
                        <option value="2">2 Decks</option>
                        <option value="4">4 Decks</option>
                        <option value="6">6 Decks</option>
                    </select>
                    <i className="pi pi-angle-right"></i>
                </label>
            </div>

            <div className="flex gap-2 justify-center">
                {modeButtons.map((btn) => {
                    const active = btn.key === mode;
                    return (
                        <button
                            key={btn.key}
                            type="button"
                            onClick={() => onChangeMode(btn.key)}
                            className={`px-3 py-1 text-xs font-semibold rounded-sm border cursor-pointer border-gray-700 transition-colors ${
                                active
                                    ? "bg-gray-700 text-white"
                                    : "bg-gray-900 text-gray-400 hover:text-white"
                            }`}
                        >
                            <span className="flex items-center gap-1">
                                <Icon name={btn.icon} className="h-4 w-4" />
                                {btn.label}
                            </span>
                        </button>
                    );
                })}
            </div>

            <div />
        </div>
    );
}

export default TopBar;
