import Show from "../lighting_core";
import type Device from "../workspace/devices/Device";

export default (
  ...args: [devices: Device[], trackBytes: Uint8Array]
) => {
  const show = new Show(...args);
  const backDevices = show.areas.all(["BACK"]).BACK ?? [];
  backDevices.forEach((device: Device) => {
    console.log(device)
    show.addKeyframe(device, "CH_RED", 255, 0);
    show.addKeyframe(device, "CH_GREEN", 0, 0); 
    show.addKeyframe(device, "CH_BLUE", 0, 0);
  });
  return show;
}
