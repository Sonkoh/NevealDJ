import type { Channel } from "./Channel"
import type Device from "./Device"

export default interface DeviceType {
    name: string
    device: typeof Device
    config: Channel[]
}