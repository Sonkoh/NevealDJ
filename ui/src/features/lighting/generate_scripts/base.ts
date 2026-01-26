import Show from '../lighting_core';
import type Device from '../workspace/devices/Device';

function show(devices: Device[], trackBytes: Uint8Array) {
    const show = new Show(devices, trackBytes);


    return show;
}


export default show;
