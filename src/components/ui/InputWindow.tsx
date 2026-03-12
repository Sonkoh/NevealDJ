import DraggableWindow from "@/components/DraggableWindow";
import { useI18n } from "@/i18n";
import { ReactNode } from "react";

const WINDOW_WIDTH = 250;
const WINDOW_HEIGHT = 320;

type InputWindowProps = {
    children?: ReactNode;
    title: string;
    open: boolean;
    onClose: () => void;
    onConfirm: () => void;
}

export function InputWindow({ children, title, open, onClose, onConfirm }: InputWindowProps) {
    const { t } = useI18n();
    return (
        <DraggableWindow
            open={open}
            onClose={onClose}
            title={""}
            width={WINDOW_WIDTH}
            height={WINDOW_HEIGHT}
            initialPosition={{ y: 0 }}
            closeAriaLabel={t("window.close")}
            contentClassName="flex flex-col"
        >
            <div className="flex flex-col gap-2">
                <p className="text-gray-400">{title}</p>
                {children ? <div className="text-sm text-gray-500">{children}</div> : null}
                <div className="flex gap-2">
                    <button
                        type="button"
                        className="cursor-pointer px-2 py-1 rounded border border-red-500/70 bg-red-950/50 text-red-200 text-xs"
                        onClick={onConfirm}
                    >
                        {t("common.confirm", "Confirm")}
                    </button>
                    <button
                        type="button"
                        className="cursor-pointer px-2 py-1 rounded border border-gray-600 bg-gray-800 text-gray-200 text-xs"
                        onClick={onClose}
                    >
                        {t("common.cancel", "Cancel")}
                    </button>
                </div>
            </div>
        </DraggableWindow>
    );
}
