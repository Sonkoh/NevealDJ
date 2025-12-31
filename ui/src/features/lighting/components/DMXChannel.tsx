import { useI18n } from "../../../i18n";

type DMXChannelProps = {
    value: string | number;
    chars?: number;
};

function DMXChannel({ value, chars = 3 }: DMXChannelProps) {
    const { t } = useI18n();
    const placeholder = t("lighting.placeholder.channel");
    const safeChars = Math.max(1, Math.floor(chars));
    const displayValue = value.toString().padStart(safeChars, "0").slice(-safeChars);
    return (
        <span className="inline-flex items-center rounded-sm bg-gray-400/10 px-1 py-0.5 text-xs font-medium text-gray-400 mr-1">
            <input
                type="text"
                inputMode="numeric"
                pattern={`[0-9]{0,${safeChars}}`}
                placeholder={placeholder}
                value={displayValue}
                readOnly
                tabIndex={-1}
                style={{ width: `${safeChars + 0.3}ch` }}
                className="border-0 bg-transparent sevenseg appearance-none outline-none text-[.8em] text-gray-300 text-center pointer-events-none select-none"
            />
        </span>
    );
}

export default DMXChannel;
