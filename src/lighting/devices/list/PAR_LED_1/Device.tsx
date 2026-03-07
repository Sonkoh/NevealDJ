import { PAR_LED } from "../../Categories";
import { Channels } from "../../Channel";
import { DeviceModel } from "../../DeviceModel";

export default class extends DeviceModel {
    public static ID = "PAR_LED_1";
    public static LABEL = "Par Led RGB";
    public static CATEGORY = PAR_LED;
    public static CHANNELS = [
        Channels.Red,
        Channels.Green,
        Channels.Blue
    ];
}
