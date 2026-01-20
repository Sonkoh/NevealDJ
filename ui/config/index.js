const fs = require("node:fs");
const path = require("node:path");

const CONFIG_FILE = path.join(__dirname, "app-config.json");
const LOCALES_DIR = path.join(__dirname, "locales");
const DEFAULTS = Object.freeze({
    language: "en",
    mixer: {
        visibleDeckCount: 2,
    },
    lighting: {
        path: null,
        dir: null,
    },
    keybinds: {
        lighting: {
            "cue-1": "Digit1",
            "cue-2": "Digit2",
            "cue-3": "Digit3",
            "cue-4": "Digit4",
            "cue-5": "Digit5",
            "cue-6": "Digit6",
            "cue-7": "Digit7",
            "cue-8": "Digit8",
            "cue-9": "Digit9",
            reset: "Digit0",
        },
    },
});

const MAX_DECKS = 6;

const clampVisibleDecks = (value) => {
    if (!Number.isFinite(value)) {
        return DEFAULTS.mixer.visibleDeckCount;
    }
    const normalized = Math.floor(value);
    if (normalized <= 0) {
        return DEFAULTS.mixer.visibleDeckCount;
    }
    return Math.min(MAX_DECKS, normalized);
};

const normalizeConfig = (input) => {
    const language = typeof input?.language === "string" ? input.language : DEFAULTS.language;
    const mixer = {
        ...DEFAULTS.mixer,
        ...(input?.mixer ?? {}),
    };
    const lightingPath = (() => {
        const candidate = input?.lighting?.path;
        if (typeof candidate === "string" && candidate.trim()) return candidate;
        return null;
    })();
    const lightingDir = (() => {
        const candidate = input?.lighting?.dir;
        if (typeof candidate === "string" && candidate.trim()) return candidate;
        return null;
    })();
    const visible = clampVisibleDecks(Number(mixer.visibleDeckCount));
    return {
        language,
        mixer: {
            visibleDeckCount: visible,
        },
        lighting: {
            path: lightingPath,
            dir: lightingDir,
        },
        keybinds: {
            lighting: typeof input?.keybinds?.lighting === "object" && input?.keybinds?.lighting
                ? input.keybinds.lighting
                : {},
        },
    };
};

const persistConfig = (config) => {
    try {
        fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
        fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
    } catch (error) {
        console.warn("[config] Failed to write config file:", error?.message ?? error);
    }
};

const loadConfig = () => {
    try {
        const existing = fs.readFileSync(CONFIG_FILE, "utf-8");
        const parsed = JSON.parse(existing);
        const normalized = normalizeConfig(parsed);
        // Persist normalized values (fills new defaults if missing)
        persistConfig(normalized);
        return normalized;
    } catch (error) {
        console.warn(
            "[config] Using default configuration, file unavailable or invalid:",
            error?.message ?? error,
        );
        persistConfig(DEFAULTS);
        return DEFAULTS;
    }
};

const loadLocale = (langCode) => {
    const safeCode = typeof langCode === "string" && langCode.trim() ? langCode.trim() : DEFAULTS.language;
    const pick = (code) => path.join(LOCALES_DIR, `${code}.json`);
    const mainPath = pick(safeCode);
    const fallbackPath = pick(DEFAULTS.language);
    try {
        const raw = fs.readFileSync(mainPath, "utf-8");
        return JSON.parse(raw);
    } catch (err) {
        if (safeCode !== DEFAULTS.language) {
            try {
                const raw = fs.readFileSync(fallbackPath, "utf-8");
                return JSON.parse(raw);
            } catch (fallbackErr) {
                console.warn("[config] Failed to load fallback locale:", fallbackErr?.message ?? fallbackErr);
            }
        }
        console.warn("[config] Failed to load locale:", err?.message ?? err);
        return {};
    }
};

module.exports = {
    loadConfig,
    configPath: CONFIG_FILE,
    defaults: DEFAULTS,
    loadLocale,
};
