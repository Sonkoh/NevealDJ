import DraggableWindow from "@/components/DraggableWindow";
import { useI18n } from "@/i18n";
import { useEffect, type ReactNode } from "react";

const WINDOW_WIDTH = 250;
const WINDOW_HEIGHT = 144;

type InputWindowProps = {
    children?: ReactNode;
    title: string;
    open: boolean;
    onClose: () => void;
    onConfirm: () => void;
}

export function InputWindow({ children, title, open, onClose, onConfirm }: InputWindowProps) {
    const { t } = useI18n();

    useEffect(() => {
        if (!open) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Enter") {
                event.preventDefault();
                onConfirm();
                return;
            }
            if (event.key === "Escape") {
                event.preventDefault();
                onClose();
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [onClose, onConfirm, open]);

    return (
        <DraggableWindow
            open={open}
            onClose={onClose}
            closeOnEscape={false}
            title={""}
            width={WINDOW_WIDTH}
            height={WINDOW_HEIGHT}
            initialPosition={{ y: 0 }}
            closeAriaLabel={t("window.close")}
            contentClassName="flex flex-col"
        >
            <div className="flex flex-col gap-2 py-2 bg-module">
                <p className="text-gray-400 text-center">{title}</p>
                {children ? <div className="text-sm text-gray-500">{children}</div> : null}
                <div className="flex gap-2 m-auto">
                    <button
                        type="button"
                        className="cursor-pointer px-2 py-1 rounded bg-red-900 text-red-200 text-xs"
                        onClick={onConfirm}
                    >
                        {t("common.confirm", "Confirm")}
                    </button>
                    <button
                        type="button"
                        className="cursor-pointer px-2 py-1 rounded bg-gray-800 text-gray-200 text-xs"
                        onClick={onClose}
                    >
                        {t("common.cancel", "Cancel")}
                    </button>
                </div>
            </div>
        </DraggableWindow>
    );
}
