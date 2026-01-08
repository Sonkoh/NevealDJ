import React, { memo } from "react";
import DMXDeviceInspector from "./DMXDeviceInspector";

type LightingInspectorPanelProps = {
  t: (key: string, fallback?: string) => string;
  configScenePath: string | null;
  configError: boolean;
  activeDevice: any | null;
  onChannelChange: (deviceId: string, channelId: string, value: number) => void;
};

const LightingInspectorPanel = memo(function LightingInspectorPanel({
  t,
  configScenePath,
  configError,
  activeDevice,
  onChannelChange,
}: LightingInspectorPanelProps) {
  return (
    <main className="h-full">
      <main className="overflow-scroll grid h-full module-1">
        {Boolean(configScenePath) && !configError && activeDevice ? (
          <div className="h-full overflow-hidden space-y-2">
            <DMXDeviceInspector device={activeDevice} onChannelChange={onChannelChange} />
          </div>
        ) : (
          <main className="grid grid-rows-[28px_1fr] h-full overflow-hidden">
            <div className="module flex justify-between items-center px-1 min-h-7">
              <p className="text-sm text-gray-400 font-bold">{t("lighting.inspectorTitle")}</p>
            </div>
            <div className="module-1 h-full"></div>
          </main>
        )}
      </main>
    </main>
  );
});

export default LightingInspectorPanel;
