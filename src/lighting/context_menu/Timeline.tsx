import { useEffect, useMemo, useRef } from "react";

export type TimelineContextMenuAction =
    | "undo"
    | "select_all"
    | "copy"
    | "cut"
    | "paste"
    | "delete";

type TimelineContextMenuProps = {
    open: boolean;
    x: number;
    y: number;
    canUndo: boolean;
    canCopy: boolean;
    canCut: boolean;
    canPaste: boolean;
    canDelete: boolean;
    onAction: (action: TimelineContextMenuAction) => void;
    onClose: () => void;
};

function clampPosition(x: number, y: number): { x: number; y: number } {
    const width = 196;
    const height = 228;
    const margin = 8;
    const maxX = Math.max(margin, window.innerWidth - width - margin);
    const maxY = Math.max(margin, window.innerHeight - height - margin);
    return {
        x: Math.max(margin, Math.min(maxX, x)),
        y: Math.max(margin, Math.min(maxY, y)),
    };
}

export function TimelineContextMenu({
    open,
    x,
    y,
    canUndo,
    canCopy,
    canCut,
    canPaste,
    canDelete,
    onAction,
    onClose,
}: TimelineContextMenuProps) {
    const menuRef = useRef<HTMLDivElement | null>(null);
    const position = useMemo(() => clampPosition(x, y), [x, y]);

    useEffect(() => {
        if (!open) return;

        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target as Node | null;
            if (target && menuRef.current?.contains(target)) return;
            onClose();
        };
        const handleEscape = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        const handleResize = () => onClose();

        window.addEventListener("pointerdown", handlePointerDown);
        window.addEventListener("keydown", handleEscape);
        window.addEventListener("resize", handleResize);
        window.addEventListener("blur", handleResize);
        return () => {
            window.removeEventListener("pointerdown", handlePointerDown);
            window.removeEventListener("keydown", handleEscape);
            window.removeEventListener("resize", handleResize);
            window.removeEventListener("blur", handleResize);
        };
    }, [onClose, open]);

    if (!open) return null;

    const Item = ({
        label,
        action,
        disabled,
    }: {
        label: string;
        action: TimelineContextMenuAction;
        disabled?: boolean;
    }) => (
        <button
            type="button"
            disabled={disabled}
            className={`w-full px-2 py-1 text-left text-[11px] ${disabled ? "cursor-not-allowed text-gray-600" : "cursor-pointer text-gray-200 hover:bg-module-1 active:bg-module-1"}`}
            onClick={() => {
                if (disabled) return;
                onAction(action);
            }}
        >
            {label}
        </button>
    );

    return (
        <div
            className="fixed inset-0 z-[120]"
            onContextMenu={(event) => {
                event.preventDefault();
            }}
        >
            <div
                ref={menuRef}
                className="absolute min-w-[196px] border border-gray-700 bg-module py-1 shadow-xl"
                style={{ left: position.x, top: position.y }}
                onClick={(event) => event.stopPropagation()}
            >
                <Item label="Undo (Ctrl+Z)" action="undo" disabled={!canUndo} />
                <div className="my-1 h-px bg-gray-700/70" />
                <Item label="Select All (Ctrl+A)" action="select_all" />
                <Item label="Copy (Ctrl+C)" action="copy" disabled={!canCopy} />
                <Item label="Cut (Ctrl+X)" action="cut" disabled={!canCut} />
                <Item label="Paste (Ctrl+V)" action="paste" disabled={!canPaste} />
                <div className="my-1 h-px bg-gray-700/70" />
                <Item label="Delete" action="delete" disabled={!canDelete} />
            </div>
        </div>
    );
}
