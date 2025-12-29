export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const nextId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export const pxToPercent = (px: number, totalPx?: number) => {
    if (!totalPx || totalPx <= 0) return 0;
    return (px / totalPx) * 100;
};
