import { listen } from "@tauri-apps/api/event";
import { invoke } from "@/tauri/invoke";

type ChannelUpdate = {
    id: string;
    value: number;
};

type ChannelsChangedPayload = {
    updates: ChannelUpdate[];
};

const CHANNELS_CHANGED_EVENT = "lighting_channels_changed";
const MIN_CHANNEL_INDEX = 1;
const MAX_CHANNEL_INDEX = 512;

export class ChannelId {
    readonly group: string;
    readonly index: number;
    readonly key: string;

    private constructor(group: string, index: number) {
        this.group = group;
        this.index = index;
        this.key = `${group}${index.toString().padStart(3, "0")}`;
    }

    static parse(raw: string): ChannelId | null {
        const trimmed = raw.trim().toUpperCase();
        if (!trimmed) return null;

        const withoutPrefix = trimmed.startsWith("CH_") ? trimmed.slice(3) : trimmed;
        const group = withoutPrefix.slice(0, 1);
        if (group < "A" || group > "P") return null;

        const rest = withoutPrefix.slice(1).replace(/^_+/, "");
        if (!/^[0-9]+$/.test(rest)) return null;

        const index = Number(rest);
        if (!Number.isFinite(index) || index < MIN_CHANNEL_INDEX || index > MAX_CHANNEL_INDEX) return null;

        return new ChannelId(group, index);
    }

    static normalize(raw: string): string | null {
        return ChannelId.parse(raw)?.key ?? null;
    }

    static normalizeList(rawList: string[]): string[] {
        const normalized: string[] = [];
        const seen = new Set<string>();
        rawList.forEach((raw) => {
            const key = ChannelId.normalize(raw);
            if (!key || seen.has(key)) return;
            seen.add(key);
            normalized.push(key);
        });
        return normalized;
    }
}

type ChannelListener = (changedIds: string[]) => void;

export class ChannelStore {
    private values = new Map<string, number>();
    private listeners = new Set<ChannelListener>();

    get(id: string): number {
        return this.values.get(id) ?? 0;
    }

    setMany(updates: ChannelUpdate[]): string[] {
        const changed: string[] = [];
        updates.forEach((update) => {
            const current = this.values.get(update.id);
            if (current === update.value) return;
            this.values.set(update.id, update.value);
            changed.push(update.id);
        });

        if (changed.length > 0) {
            this.listeners.forEach((listener) => listener(changed));
        }

        return changed;
    }

    subscribe(listener: ChannelListener): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }
}

export class ChannelController {
    private static instance: ChannelController | null = null;
    private store = new ChannelStore();
    private pendingFetchIds = new Set<string>();
    private pendingFetchTimer: number | null = null;
    private connected = false;
    private connectPromise: Promise<void> | null = null;

    private constructor() {}

    static getInstance(): ChannelController {
        if (!ChannelController.instance) {
            ChannelController.instance = new ChannelController();
        }
        void ChannelController.instance.ensureConnected();
        return ChannelController.instance;
    }

    subscribe(listener: ChannelListener): () => void {
        return this.store.subscribe(listener);
    }

    getValue(id: string): number {
        return this.store.get(id);
    }

    ensure(ids: string[]): void {
        const normalized = ChannelId.normalizeList(ids);
        normalized.forEach((id) => {
            this.pendingFetchIds.add(id);
        });
        this.scheduleFetch();
    }

    async setValues(updates: ChannelUpdate[]): Promise<void> {
        const normalized = this.normalizeUpdates(updates);
        if (normalized.length === 0) return;

        this.store.setMany(normalized);
        await this.ensureConnected();

        try {
            const result = await invoke<ChannelUpdate[]>("set_lighting_channels", {
                updates: normalized,
            });
            this.store.setMany(this.normalizeUpdates(result));
        } catch (error) {
            console.warn("lighting channels update failed", error);
        }
    }

    private scheduleFetch() {
        if (this.pendingFetchTimer != null) return;
        this.pendingFetchTimer = window.setTimeout(() => {
            const ids = Array.from(this.pendingFetchIds);
            this.pendingFetchIds.clear();
            this.pendingFetchTimer = null;
            void this.fetch(ids);
        }, 0);
    }

    private async fetch(ids: string[]): Promise<void> {
        if (ids.length === 0) return;
        await this.ensureConnected();

        try {
            const result = await invoke<ChannelUpdate[]>("get_lighting_channels", {
                channels: ids,
            });
            this.store.setMany(this.normalizeUpdates(result));
        } catch (error) {
            console.warn("lighting channels fetch failed", error);
        }
    }

    private async ensureConnected(): Promise<void> {
        if (this.connected) return;
        if (!this.connectPromise) {
            this.connectPromise = this.connect();
        }
        await this.connectPromise;
    }

    private async connect(): Promise<void> {
        this.connected = true;
        await listen<ChannelsChangedPayload>(CHANNELS_CHANGED_EVENT, (event) => {
            const updates = event.payload?.updates ?? [];
            this.store.setMany(this.normalizeUpdates(updates));
        });
    }

    private normalizeUpdates(updates: ChannelUpdate[]): ChannelUpdate[] {
        const normalized: ChannelUpdate[] = [];
        updates.forEach((update) => {
            const id = ChannelId.normalize(update.id);
            if (!id) return;
            const value = Math.max(0, Math.min(255, Math.round(update.value)));
            normalized.push({ id, value });
        });
        return normalized;
    }
}

export class ChannelSubscription {
    private controller: ChannelController;
    private ids: string[];
    private idSet: Set<string>;

    constructor(controller: ChannelController, rawIds: string[]) {
        this.controller = controller;
        this.ids = ChannelId.normalizeList(rawIds);
        this.idSet = new Set(this.ids);
    }

    ensureLoaded(): void {
        if (this.ids.length === 0) return;
        this.controller.ensure(this.ids);
    }

    getValue(): number | null {
        if (this.ids.length === 0) return null;
        const first = this.controller.getValue(this.ids[0]);
        for (let i = 1; i < this.ids.length; i += 1) {
            if (this.controller.getValue(this.ids[i]) !== first) {
                return null;
            }
        }
        return first;
    }

    async setValue(next: number): Promise<void> {
        if (this.ids.length === 0) return;
        const updates = this.ids.map((id) => ({ id, value: next }));
        await this.controller.setValues(updates);
    }

    subscribe(listener: () => void): () => void {
        return this.controller.subscribe((changed) => {
            if (changed.some((id) => this.idSet.has(id))) {
                listener();
            }
        });
    }
}
