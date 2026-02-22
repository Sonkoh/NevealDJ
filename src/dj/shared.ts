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
const sourceTempoCache = new Map<string, number | null>();
const sourceTempoPending = new Map<string, Promise<number | null>>();
const tempoListeners = new Map<string, Set<(tempo: number | null) => void>>();
let tempoQueue: Promise<void> = Promise.resolve();
let tempoQueueToken = 0;

function emitTempo(path: string, tempo: number | null) {
    const listeners = tempoListeners.get(path);
    if (!listeners || listeners.size === 0) return;
    listeners.forEach((listener) => listener(tempo));
}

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
            emitTempo(path, tempo);
            return tempo;
        })
        .catch((err) => {
            tempoPending.delete(path);
            throw err;
        });

    tempoPending.set(path, request);
    return request;
}

export function subscribeTrackTempo(path: string, listener: (tempo: number | null) => void) {
    if (!path) return () => {};

    let set = tempoListeners.get(path);
    if (!set) {
        set = new Set();
        tempoListeners.set(path, set);
    }
    set.add(listener);

    if (tempoCache.has(path)) {
        listener(tempoCache.get(path) ?? null);
    }

    return () => {
        const listeners = tempoListeners.get(path);
        if (!listeners) return;
        listeners.delete(listener);
        if (listeners.size === 0) {
            tempoListeners.delete(path);
        }
    };
}

export async function getTrackSourceTempo(path: string): Promise<number | null> {
    if (!path) return null;
    if (sourceTempoCache.has(path)) {
        return sourceTempoCache.get(path) ?? null;
    }

    const pending = sourceTempoPending.get(path);
    if (pending) {
        return pending;
    }

    const request = invoke<number | null>("get_track_source_tempo", { path })
        .then((tempo) => {
            sourceTempoCache.set(path, tempo);
            sourceTempoPending.delete(path);
            return tempo;
        })
        .catch((err) => {
            sourceTempoPending.delete(path);
            throw err;
        });

    sourceTempoPending.set(path, request);
    return request;
}

export async function setTrackTempo(path: string, bpm: number): Promise<number | null> {
    if (!path) return null;
    const next = await invoke<number | null>("set_track_tempo", { path, bpm });
    tempoCache.delete(path);
    tempoPending.delete(path);
    emitTempo(path, next);
    return next;
}

export async function setDeckPlaybackRate(deck: number, playbackRate: number) {
    if (!Number.isFinite(deck) || deck <= 0) return null;
    if (!Number.isFinite(playbackRate) || playbackRate < 0) return null;
    return invoke("set_deck_playback_rate", { deck, playbackRate });
}

export async function setDeckPitchBend(deck: number, bendRatio: number) {
    if (!Number.isFinite(deck) || deck <= 0) return null;
    if (!Number.isFinite(bendRatio) || bendRatio < 0) return null;
    return invoke("set_deck_pitch_bend", { deck, bendRatio });
}
