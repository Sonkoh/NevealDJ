import Show from "../lighting_core";
import type Device from "../workspace/devices/Device";

export default (
  ...args: [devices: Device[], trackBytes: Uint8Array]
) => {
  const show = new Show(...args);
  const backDevices = show.areas.all(["BACK"]).BACK ?? [];
  backDevices.forEach((device: Device) => {
    show.addKeyframeRgb(device, { r: 255, g: 0, b: 0 }, 0);
  });
  return show;
}
