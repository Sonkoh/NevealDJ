import {
    useDismissNotification,
    useNotificationsState,
} from "@/notifications/NotificationsContext";
import { useI18n } from "@/i18n";

const KIND_CLASSES: Record<string, string> = {
    info: "text-sky-200",
    success: "text-emerald-200",
    error: "text-rose-200",
};

function BottomBar() {
    const current = useNotificationsState();
    const dismiss = useDismissNotification();
    const { t } = useI18n();

    const renderedMessage = (() => {
        if (!current) return "";
        const raw = current.message ?? "";
        const key = raw.startsWith("i18n:") ? raw.slice(5) : raw;
        const isKey = /^[a-z][a-z0-9]*(?:\.[a-z0-9_]+)+$/.test(key);
        if (!isKey) return raw;
        const translated = t(key);
        return translated === key ? raw : translated;
    })();

    return (
        <div className="module-1 h-[25px] px-2 text-white/50 text-sm flex items-center justify-between">
            <span className={current ? KIND_CLASSES[current.kind] : undefined}>
                {renderedMessage}
            </span>
            {current ? (
                <button
                    type="button"
                    onClick={dismiss}
                    className="text-white/60 hover:text-white cursor-pointer"
                >
                    <span className="material-symbols-outlined text-[16px]!">close</span>
                </button>
            ) : null}
        </div>
    );
}

export default BottomBar;
