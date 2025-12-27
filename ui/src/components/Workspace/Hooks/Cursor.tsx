type Pan = { x: number; y: number };

export const mapClientToContent = (
    target: HTMLElement,
    clientX: number,
    clientY: number,
    pan: Pan = { x: 0, y: 0 },
    zoom: number = 1,
) => {
    const rect = target.getBoundingClientRect();
    if (!rect) return null;
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const x = (px - pan.x) / zoom;
    const y = (py - pan.y) / zoom;
    return { x, y, width: rect.width, height: rect.height };
};

export const getRelativePoint = (
    target: HTMLElement,
    clientX: number,
    clientY: number,
    pan: Pan = { x: 0, y: 0 },
    zoom: number = 1,
) => {
    const mapped = mapClientToContent(target, clientX, clientY, pan, zoom);
    if (!mapped) return null;
    const x = (mapped.x / mapped.width) * 100;
    const y = (mapped.y / mapped.height) * 100;
    return { x, y };
};
