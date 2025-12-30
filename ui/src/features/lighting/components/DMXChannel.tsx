import { useI18n } from "../../../i18n";

function DMXChannel({ value }: { value: string|number }) {
    const { t } = useI18n();
    const placeholder = t("lighting.placeholder.channel");
    return (
        <span className="inline-flex items-center rounded-sm bg-gray-400/10 px-1 py-0.5 text-xs font-medium text-gray-400 mr-1">
            <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]{0,3}"
                placeholder={placeholder}
                value={value.toString().padStart(3, "0").slice(-3)}
                readOnly
                tabIndex={-1}
                className="border-0 bg-transparent w-[3.3ch] sevenseg appearance-none outline-none text-[.8em] text-gray-300 text-center pointer-events-none select-none"
            />
        </span>
    );
}

export default DMXChannel;
