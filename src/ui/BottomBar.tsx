import {
    useDismissNotification,
    useNotificationsState,
} from "@/notifications/NotificationsContext";

const KIND_CLASSES: Record<string, string> = {
    info: "text-sky-200",
    success: "text-emerald-200",
    error: "text-rose-200",
};

function BottomBar() {
    const current = useNotificationsState();
    const dismiss = useDismissNotification();

    return (
        <div className="module-1 h-[25px] px-2 text-white/50 text-sm flex items-center justify-between">
            <span className={current ? KIND_CLASSES[current.kind] : undefined}>
                {current ? current.message : ""}
            </span>
            {current ? (
                <button
                    type="button"
                    onClick={dismiss}
                    className="text-white/60 hover:text-white"
                    aria-label="Dismiss notification"
                >
                    <span className="material-symbols-outlined text-[16px]">close</span>
                </button>
            ) : null}
        </div>
    );
}

export default BottomBar;
