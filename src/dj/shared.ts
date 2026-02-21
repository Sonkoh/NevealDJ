import { invoke } from "@tauri-apps/api/core";

export interface Track {
    path: string,
    title: string,
    artist: string,
    bpm: number,
    duration: number,
    created_at: number,
}

const tempoCache = new Map<string, number | null>();
const tempoPending = new Map<string, Promise<number | null>>();
let tempoQueue: Promise<void> = Promise.resolve();
let tempoQueueToken = 0;

export function bumpTempoQueueToken() {
    tempoQueueToken += 1;
}

export function getTempoQueueToken() {
    return tempoQueueToken;
}

export function enqueueTempoTask(task: (token: number) => Promise<void>) {
    const token = tempoQueueToken;
    tempoQueue = tempoQueue.then(() => task(token)).catch(() => {});
}

export async function getTrackTempo(path: string): Promise<number | null> {
    if (!path) return null;
    if (tempoCache.has(path)) {
        return tempoCache.get(path) ?? null;
    }

    const pending = tempoPending.get(path);
    if (pending) {
        return pending;
    }

    const request = invoke<number | null>("get_track_tempo", { path })
        .then((tempo) => {
            tempoCache.set(path, tempo);
            tempoPending.delete(path);
            return tempo;
        })
        .catch((err) => {
            tempoPending.delete(path);
            throw err;
        });

    tempoPending.set(path, request);
    return request;
}

export async function setTrackTempo(path: string, bpm: number): Promise<number | null> {
    if (!path) return null;
    const next = await invoke<number | null>("set_track_tempo", { path, bpm });
    tempoCache.set(path, next);
    tempoPending.delete(path);
    return next;
}
