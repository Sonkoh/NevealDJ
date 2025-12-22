import type { LightingDevice } from "../types/lighting";

type Props = {
  device: LightingDevice | null;
  hasScene: boolean;
  hasConfigError: boolean;
};

function DMXDeviceInspector({ device, hasScene, hasConfigError }: Props) {
  if (!hasScene || hasConfigError || !device) {
    return null;
  }

  return (
    <main>
      <div className="module-1">
        <div className="p-2 overflow-auto h-full">
          <pre className="text-xs text-gray-300 whitespace-pre-wrap break-words">
            {JSON.stringify(device, null, 2)}
          </pre>
        </div>
      </div>
    </main>
  );
}

export default DMXDeviceInspector;
