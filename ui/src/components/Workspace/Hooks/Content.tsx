import type Device from "../Devices/Device";

function Content({ devices, zoom, pan }: { devices: Device[]; zoom: number; pan: { x: number; y: number } }) {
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
            {devices.map((device: Device) => device.render(false, () => {}))}
        </div>
    );
}

export default Content;