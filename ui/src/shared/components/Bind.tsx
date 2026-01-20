import { useEffect, useMemo, useState } from "react";

type BindProps = {
    label: string;
    value?: string | null;
    onChange: (next: string | null) => void;
};

const formatKey = (code?: string | null) => {
    if (!code) return "Unassigned";
    if (code.startsWith("Key")) return code.slice(3);
    if (code.startsWith("Digit")) return code.slice(5);
    if (code.startsWith("Numpad")) return `Num ${code.slice(6)}`;
    return code;
};

function Bind({ label, value, onChange }: BindProps) {
    const [capturing, setCapturing] = useState(false);
    const display = useMemo(() => formatKey(value), [value]);

    useEffect(() => {
        if (!capturing) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            event.preventDefault();
            event.stopPropagation();
            if (event.code === "Escape") {
                setCapturing(false);
                return;
            }
            if (event.repeat) return;
            onChange(event.code);
            setCapturing(false);
        };
        window.addEventListener("keydown", handleKeyDown, true);
        return () => {
            window.removeEventListener("keydown", handleKeyDown, true);
        };
    }, [capturing, onChange]);

    return (
        <div className="module flex items-center justify-between gap-2 px-2 h-9">
            <span className="text-xs text-gray-300">{label}</span>
            <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400 min-w-[70px] text-right">
                    {capturing ? "Press key..." : display}
                </span>
                <button
                    type="button"
                    className="h-7 px-2 text-xs rounded border border-gray-700 bg-gray-900 text-gray-300 hover:bg-gray-800"
                    onClick={() => setCapturing(true)}
                    disabled={capturing}
                >
                    Set
                </button>
                <button
                    type="button"
                    className="h-7 px-2 text-xs rounded border border-gray-700 bg-transparent text-gray-400 hover:bg-gray-900"
                    onClick={() => onChange(null)}
                    disabled={capturing}
                >
                    Clear
                </button>
            </div>
        </div>
    );
}

export default Bind;
