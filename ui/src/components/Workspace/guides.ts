import { TRUSS_HEIGHT } from "./constants";
import type { StageItem } from "./types";
import { clamp } from "./helpers";

export const getTrussBounds = (item: StageItem, stage: DOMRect) => {
    const widthPercent = item.width ?? 0;
    const heightPx = item.height ?? TRUSS_HEIGHT;
    const widthPx = (widthPercent / 100) * stage.width;
    const halfW = widthPx / 2;
    const halfH = heightPx / 2;
    const rad = (item.rotation ?? 0) * (Math.PI / 180);
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const extentX = Math.abs(halfW * cos) + Math.abs(halfH * sin);
    const extentY = Math.abs(halfW * sin) + Math.abs(halfH * cos);
    const pos = (item as any).position ?? { x: 0, y: 0 };
    const centerPxX = ((pos.x ?? 0) / 100) * stage.width;
    const centerPxY = ((pos.y ?? 0) / 100) * stage.height;
    const left = ((centerPxX - extentX) / stage.width) * 100;
    const right = ((centerPxX + extentX) / stage.width) * 100;
    const top = ((centerPxY - extentY) / stage.height) * 100;
    const bottom = ((centerPxY + extentY) / stage.height) * 100;
    return {
        centerX: clamp(pos.x ?? 0, -400, 400),
        centerY: clamp(pos.y ?? 0, -400, 400),
        left,
        right,
        top,
        bottom,
    };
};

export const computeAlignmentGuides = (
    moving: Array<ReturnType<typeof getTrussBounds>>,
    others: Array<ReturnType<typeof getTrussBounds>>,
    stage: DOMRect,
    tolerancePx: number,
) => {
    const tolX = (tolerancePx / stage.width) * 100;
    const tolY = (tolerancePx / stage.height) * 100;
    const xs: number[] = [];
    const ys: number[] = [];
    const addIfClose = (list: number[], value: number, tol: number) => {
        const exists = list.some((v) => Math.abs(v - value) <= tol / 2);
        if (!exists) list.push(value);
    };
    for (const mv of moving) {
        for (const ob of others) {
            if (Math.abs(mv.left - ob.left) <= tolX) addIfClose(xs, ob.left, tolX);
            if (Math.abs(mv.left - ob.right) <= tolX) addIfClose(xs, ob.right, tolX);
            if (Math.abs(mv.right - ob.left) <= tolX) addIfClose(xs, ob.left, tolX);
            if (Math.abs(mv.right - ob.right) <= tolX) addIfClose(xs, ob.right, tolX);
            if (Math.abs(mv.centerX - ob.centerX) <= tolX) addIfClose(xs, ob.centerX, tolX);

            if (Math.abs(mv.top - ob.top) <= tolY) addIfClose(ys, ob.top, tolY);
            if (Math.abs(mv.top - ob.bottom) <= tolY) addIfClose(ys, ob.bottom, tolY);
            if (Math.abs(mv.bottom - ob.top) <= tolY) addIfClose(ys, ob.top, tolY);
            if (Math.abs(mv.bottom - ob.bottom) <= tolY) addIfClose(ys, ob.bottom, tolY);
            if (Math.abs(mv.centerY - ob.centerY) <= tolY) addIfClose(ys, ob.centerY, tolY);
        }
    }
    return { x: xs, y: ys };
};
