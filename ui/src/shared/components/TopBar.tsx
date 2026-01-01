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
        <div className="grid grid-cols-[1fr_auto_1fr] items-center module-1 px-2 gap-3 cursor-grab active:cursor-grabbing">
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
            <main className="flex flex-row module-1">
                {modeButtons.map((btn) => {
                    const active = btn.key === mode;
                    return (
                        <button
                            key={btn.key}
                            type="button"
                            onClick={() => onChangeMode(btn.key)}
                            className={`module border-0 border-t-2 py-2 px-4 cursor-pointer ${active
                                ? "border-emerald-400 text-emerald-200"
                                : "border-transparent text-gray-500 hover:text-gray-300"
                                }`}
                        >
                            {btn.label}
                        </button>
                    );
                })}
            </main>
            <div className="flex justify-end gap-1">
                {/* Settings */}
                <button className="border-gray-900 border-solid border rounded size-6 flex items-center justify-center bg-gray-950 hover:bg-gray-900 cursor-pointer" title={"Settings"}>
                    <i className="pi pi-cog text-gray-800 text-[.8em]"></i>
                </button>
                {/* Minimize Window */}
                <button className="border-gray-900 border-solid border rounded size-6 flex items-center justify-center bg-gray-950 hover:bg-gray-900 cursor-pointer" title={"Minimize Window"}>
                    <i className="pi pi-minus text-gray-800 text-[.8em]"></i>
                </button>
                {/* Restore */}
                <button className="border-gray-900 border-solid border rounded size-6 flex items-center justify-center bg-gray-950 hover:bg-gray-900 cursor-pointer" title={"Restore Window"}>
                    <i className="pi pi-window-minimize text-gray-800 text-[.8em]"></i>
                </button>
                {/* Maximize */}
                <button className="border-gray-900 border-solid border rounded size-6 flex items-center justify-center bg-gray-950 hover:bg-gray-900 cursor-pointer" title={"Maximize Window"}>
                    <i className="pi pi-window-maximize text-gray-800 text-[.8em]"></i>
                </button>
                {/* Close */}
                <button className="border-gray-900 border-solid border rounded size-6 flex items-center justify-center bg-gray-950 text-gray-800 hover:bg-red-950 hover:text-red-800 hover:border-red-800 cursor-pointer transition-colors" title={"Close Window"}>
                    <i className="pi pi-times text-[.8em]"></i>
                </button>
            </div>
        </div>
    );
}

export default TopBar;
 
