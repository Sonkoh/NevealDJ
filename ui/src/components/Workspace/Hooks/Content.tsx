import type Device from "../Devices/Device";
import { useLightingContext } from "../../../contexts/LightingContext";

function Content({ devices, zoom, pan }: { devices: Device[]; zoom: number; pan: { x: number; y: number } }) {
    const { selectedDeviceIds, dmxValues } = useLightingContext();
    if (devices.length === 0)
        return (
            <div className="absolute inset-0 flex items-center justify-center text-gray-500 text-sm">
                Arrastra luces o trusses desde la paleta para armar tu escenario.
            </div>
        );

    const style: React.CSSProperties = {
        position: 'absolute',
        inset: 0,
        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        transformOrigin: '0 0',
    };

    return (
        <div style={style}>
            {devices.map((device: Device) => {
                const isSelected = selectedDeviceIds.includes(String(device.id));
                device.selected = isSelected;
                device.dmxValues = dmxValues;
                if (device.enabled)
                    return device.render(dmxValues);
                else
                    return <></>
            })}
        </div>
    );
}

export default Content;
