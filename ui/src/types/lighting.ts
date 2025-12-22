export type LightingDevice = {
  id: string | number;
  name: string;
  icon?: any;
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

export type DeviceType = "FOG_MACHINE" | "PAR_LED" | "BEAM";
