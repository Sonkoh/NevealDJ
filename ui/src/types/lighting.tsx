import type { JSX } from "react";
import type Truss from "../components/Workspace/Devices/Truss";
import type Device from "../components/Workspace/Devices/Device";
import type ParLed from "../components/Workspace/Devices/ParLed";
import type Strobe from "../components/Workspace/Devices/Strobe";

export type Layout = {
  id: string;
  label?: string;
  x: number;
  y: number;
  width: number;
  rotation?: number;
};

export type DeviceChannel = {
  key: number;
  name?: string;
};

export type DeviceType =
  | typeof Truss.ID
  | typeof ParLed.ID
  | typeof Strobe.ID
// | "TRUSS"
// | "CUSTOM"
// | "FOG_MACHINE"
// | "WASH_MOVING_HEAD"
// | "BEAM_MOVING_HEAD"
// | "SPOT_MOVING_HEAD"
// | "STROBE"
// | "HAZER"
// | "CO2"
// | "SPARKULAR"
// | "DMX_FAN"
// | "PIXEL_BAR"
// | "MATRIX_PANEL"
// | "LASER"
// | "DMX_NODE"
// | "DIMMER_PACK"
// | "RELAY";

export type ClipboardItem = Omit<Device, "id">;

export type PaletteItem = {
  id?: string;
  device_type: DeviceType;
  label: string;
  icon?: JSX.Element;
};

export type Props = {
  selectedScene: string
  scenePath?: string | null;
  onCreateDevice: (node: any) => void;
  onFocusDevice: (deviceId: string | number) => void;
};

export type WorkspaceHandle = {
  handlePaletteDragStart: (
    device: typeof Device,
  ) => (event: React.DragEvent<HTMLButtonElement>) => void;
  clearLayout: () => void;
};
