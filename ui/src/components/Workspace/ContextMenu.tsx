import type { ClipboardItem } from "./types";

type Props = {
    contextMenu: {
        x: number;
        y: number;
        selection: string[];
        point?: { x: number; y: number } | null;
    } | null;
    hasSelection: boolean;
    hasClipboard: boolean;
    onCopy: () => void;
    onPaste: () => void;
    onDuplicate: () => void;
    onDelete: () => void;
};

function ContextMenu({ contextMenu, hasSelection, hasClipboard, onCopy, onPaste, onDuplicate, onDelete }: Props) {
    if (!contextMenu) return null;
    return (
        <div
            className="absolute z-50 border border-gray-700 text-gray-100 bg-gray-800 rounded shadow-2xl text-xs overflow-hidden opacity-80 flex flex-col gap-px"
            style={{ top: contextMenu.y, left: contextMenu.x }}
            onClick={(e) => e.stopPropagation()}
        >
            {hasSelection ? (
                <button
                    className="text-left px-2 py-1 border border-gray-700 bg-gray-800 text-gray-100 hover:bg-white/5 cursor-pointer"
                    onClick={onCopy}
                >
                    Copiar
                </button>
            ) : null}
            {hasClipboard ? (
                <button
                    className="text-left px-2 py-1 border border-gray-700 bg-gray-800 text-gray-100 hover:bg-white/5 cursor-pointer"
                    onClick={onPaste}
                >
                    Pegar
                </button>
            ) : null}
            {hasSelection ? (
                <>
                    <button
                        className="text-left px-2 py-1 border border-gray-700 bg-gray-800 text-gray-100 hover:bg-white/5 cursor-pointer"
                        onClick={onDuplicate}
                    >
                        Duplicar
                    </button>
                    <button
                        className="text-left px-2 py-1 border border-gray-700 bg-gray-800 text-red-200 hover:bg-red-500/10 cursor-pointer"
                        onClick={onDelete}
                    >
                        Eliminar
                    </button>
                </>
            ) : null}
        </div>
    );
}

export default ContextMenu;
