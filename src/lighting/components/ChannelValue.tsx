type ChannelProps = {
    value: string | number | null;
    chars?: number;
};

function ChannelValue({ value, chars = 3 }: ChannelProps) {
    const safeChars = Math.max(1, Math.floor(chars));
    const isMixed = value == null;
    const displayValue = isMixed
        ? "-".repeat(safeChars)
        : value.toString().padStart(safeChars, "0").slice(-safeChars);
    return (
        <span className="inline-flex items-center rounded-sm bg-gray-400/10 px-1 py-0.5 text-xs font-medium text-gray-400">
            <input
                type="text"
                inputMode="numeric"
                pattern={`[0-9]{0,${safeChars}}`}
                value={displayValue}
                readOnly
                tabIndex={-1}
                style={{ width: `${safeChars + 0.3}ch` }}
                className={`border-0 bg-transparent sevenseg appearance-none outline-none text-[.8em] text-center pointer-events-none select-none ${isMixed ? "text-gray-500" : "text-gray-300"}`}
            />
        </span>
    );
}

export default ChannelValue;
