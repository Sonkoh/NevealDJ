type Props = {
    onZoomIn: () => void;
    onZoomOut: () => void;
    onReset: () => void;
};

function ZoomControls({ onZoomIn, onZoomOut, onReset }: Props) {
    return (
        <div className="absolute right-3 bottom-3 flex flex-col gap-2">
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onZoomIn();
                }}
                className="h-7 w-7 rounded-full border border-gray-700 text-gray-100 bg-gray-800 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer text-sm"
                title="Zoom in"
            >
                +
            </button>
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onZoomOut();
                }}
                className="h-7 w-7 rounded-full border border-gray-700 text-gray-100 bg-gray-800 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer text-sm"
                title="Zoom out"
            >
                –
            </button>
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onReset();
                }}
                className="h-7 w-7 rounded-full border border-gray-700 text-gray-100 bg-gray-800 shadow-[0_0_8px_rgba(0,0,0,0.4)] text-[10px] flex items-center justify-center cursor-pointer"
                title="Reset zoom"
            >
                1x
            </button>
        </div>
    );
}

export default ZoomControls;
