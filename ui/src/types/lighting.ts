export type LightingDevice = {
  id: string | number;
  name: string;
  children?: LightingDevice[];
  enabled?: boolean;
  type?: DeviceType;
  channels?: DeviceChannel[];
  assigned_channel?: number|null;
  position?: number;
  [key: string]: any;
};

export type TrussLayout = {
  id: string;
  label?: string;
  x: number;
  y: number;
  width: number;
  rotation?: number;
  color?: string;
};

export type DeviceChannel = {
  key: number;
  name?: string;
};

export type DeviceType =
  | "CUSTOM"
  | "FOG_MACHINE"
  | "PAR_LED"
  | "WASH_MOVING_HEAD"
  | "BEAM_MOVING_HEAD"
  | "SPOT_MOVING_HEAD"
  | "STROBE"
  | "HAZER"
  | "CO2"
  | "SPARKULAR"
  | "DMX_FAN"
  | "PIXEL_BAR"
  | "MATRIX_PANEL"
  | "LASER"
  | "DMX_NODE"
  | "DIMMER_PACK"
  | "RELAY";
