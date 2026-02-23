import { invoke as tauriInvoke } from "@tauri-apps/api/core";

const FALLBACK_BACKEND_ERROR_KEY = "errors.backend.generic";
const I18N_PREFIX = "i18n:";
const I18N_KEY_PATTERN = /^[a-z][a-z0-9]*(?:\.[a-z0-9_]+)+$/;

function rawErrorMessage(error: unknown): string {
    if (error instanceof Error) return error.message;
    if (typeof error === "string") return error;
    return String(error ?? "");
}

export function normalizeInvokeErrorToKey(error: unknown): string {
    const raw = rawErrorMessage(error).trim();
    if (!raw) return FALLBACK_BACKEND_ERROR_KEY;

    if (raw.startsWith(I18N_PREFIX)) {
        const key = raw.slice(I18N_PREFIX.length).trim();
        if (I18N_KEY_PATTERN.test(key)) return key;
    }

    if (I18N_KEY_PATTERN.test(raw)) return raw;

    return FALLBACK_BACKEND_ERROR_KEY;
}

export async function invoke<T>(
    command: string,
    args?: Record<string, unknown>,
): Promise<T> {
    try {
        return await tauriInvoke<T>(command, args);
    } catch (error) {
        throw new Error(normalizeInvokeErrorToKey(error));
    }
}
