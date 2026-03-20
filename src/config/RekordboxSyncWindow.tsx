import DraggableWindow from "@/components/DraggableWindow";
import { useI18n } from "@/i18n";
import { useLighting } from "@/lighting/Context";

type ConfigWindowProps = {
    open: boolean;
    onClose: () => void;
};

const WINDOW_WIDTH = 250;
const WINDOW_HEIGHT = 100;

export default function RekordboxSyncWindow({ open, onClose }: ConfigWindowProps) {
    const { t } = useI18n();
    const { rekordboxVersion } = useLighting();

    return (
        <DraggableWindow
            open={open}
            onClose={onClose}
            title={"Rekordbox Sync"}
            width={WINDOW_WIDTH}
            height={WINDOW_HEIGHT}
            initialPosition={{ y: 52 }}
            closeAriaLabel={t("window.close")}
            contentClassName="flex flex-col"
        >
            <main className="flex-col flex flex-1">
                <div className="bg-module-1 sevenseg text-center py-2">
                    {rekordboxVersion ?? "OFF"}
                </div>
                <div className="flex-1 bg-module">
                    <p className="text-white/70 p-2 text-[.8em]">Open Rekordbox 6.8.5 or 7.2.2 for connect.</p>
                </div>
            </main>
        </DraggableWindow>
    );
}
