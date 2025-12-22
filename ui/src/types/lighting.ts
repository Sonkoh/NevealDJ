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

export type DeviceChannel = {
  id: string | number;
  key: number;
  value: number;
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
