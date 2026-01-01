const { ipcMain, BrowserWindow, app, shell } = require("electron");
const { Worker } = require("node:worker_threads");
const path = require("node:path");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const { loadConfig, loadLocale, configPath, defaults: CONFIG_DEFAULTS } = require("./config");

const resolveEngineModule = () => {
    const packaged = path.join(__dirname, "sound_engine", "index.js");
    const dev = path.join(__dirname, "..", "sound_engine", "index.js");
    if (fs.existsSync(packaged)) return packaged;
    return dev;
};

const resolveLightingEngineModule = () => {
    const packaged = path.join(__dirname, "lighting_engine", "index.js");
    const dev = path.join(__dirname, "..", "lighting_engine", "index.js");
    if (fs.existsSync(packaged)) return packaged;
    return dev;
};

const engineModulePath = resolveEngineModule();
const lightingModulePath = resolveLightingEngineModule();
const { DjEngine, init, getTrackMetadata, updateTrackMetadata } = require(engineModulePath);
const {
    LightingEngine,
    init: initLightingEngine,
    lightingScenesDir,
    listScenes,
    listDeviceTypes,
    createScene,
    readScene,
    setActiveScene,
    getActiveScene,
    createDeviceTemplate,
    addDeviceToScene,
    deleteDeviceFromScene,
    setDeviceChannel,
    setDeviceMeta,
    setSceneDeviceFolders,
    setSceneDeviceTypes,
    setSceneTrusses,
    setSceneLayoutUnit,
    setSceneCues,
    undoScene,
    flushSceneWrites,
    getDmxValue,
    setDmxValue,
    getDmxUniverse,
} = require(lightingModulePath);

init();
initLightingEngine();

app.on("before-quit", () => {
    try {
        flushSceneWrites?.();
    } catch (err) {
        console.warn("[lighting:flush-scene-writes] failed", err);
    }
});

const engine = new DjEngine();
const lightingEngine = new LightingEngine();
const projectRoot = path.join(__dirname, "..");
const filesDir = path.join(projectRoot, "files");
const systemRoot = path.parse(process.cwd()).root || path.sep;
const resolveFilePath = (filePath) => {
    if (!filePath) return null;
    if (path.isAbsolute(filePath)) {
        return filePath;
    }
    return path.join(projectRoot, filePath);
};

const loadTestDeck = () => {
    const testFile = path.join(filesDir, "test.wav");
    if (fs.existsSync(testFile)) {
        try {
            engine.loadTrack(1, testFile);
        } catch (error) {
            console.error("[engine] failed to load test deck", error);
        }
    } else {
        console.warn("[engine] test.mp3 not found in files/");
    }
};

const broadcastEngineState = () => {
    const state = engine.getState();
    BrowserWindow.getAllWindows().forEach((win) => {
        win.webContents.send("engine:state", state);
    });
};

const SUPPORTED_AUDIO_EXTENSIONS = new Set([".mp3", ".wav"]);

const deckMetadataStore = new Map();
const directoryCache = new Map();
let metadataWorker = null;
let metadataTaskId = 0;
const metadataPending = new Map();
const METER_BROADCAST_INTERVAL_MS = 50;
let meterTimer = null;

const ensureMetadataWorker = () => {
    if (metadataWorker) return;
    const workerPath = path.join(__dirname, "metadataWorker.js");
    metadataWorker = new Worker(workerPath);

    metadataWorker.on("message", (msg) => {
        const { id, result, error } = msg || {};
        const pending = metadataPending.get(id);
        if (!pending) return;
        metadataPending.delete(id);
        if (error) {
            pending.reject(new Error(error));
        } else {
            pending.resolve(result);
        }
    });

    metadataWorker.on("error", (err) => {
        console.error("[metadata-worker] error", err);
        metadataPending.forEach(({ reject }) => reject(err));
        metadataPending.clear();
        metadataWorker = null;
    });

    metadataWorker.on("exit", (code) => {
        if (code !== 0) {
            console.warn("[metadata-worker] exited with code", code);
        }
        metadataPending.forEach(({ reject }) => reject(new Error("metadata worker exited")));
        metadataPending.clear();
        metadataWorker = null;
    });
};

// Meter broadcaster: keep UI VU meters in sync while audio plays
const startMeterBroadcast = () => {
    if (meterTimer) return;
    meterTimer = setInterval(() => {
        broadcastEngineState();
    }, METER_BROADCAST_INTERVAL_MS);
};

startMeterBroadcast();

const getTrackMetadataAsync = (filePath) =>
    new Promise((resolve, reject) => {
        ensureMetadataWorker();
        const id = ++metadataTaskId;
        metadataPending.set(id, { resolve, reject });
        metadataWorker.postMessage({ id, filePath });
    });

const listDirectories = async (targetPath) => {
    const basePath = targetPath ? path.resolve(targetPath) : systemRoot;
    let mtimeMs = null;
    try {
        const stat = await fsp.stat(basePath);
        mtimeMs = stat.mtimeMs;
        const cached = directoryCache.get(basePath);
        if (cached && cached.mtimeMs === mtimeMs) {
            return cached.data;
        }
    } catch (err) {
        // ignore stat errors, fall through to fresh read
    }

    const entries = await fsp.readdir(basePath, { withFileTypes: true });
    const directories = entries
        .filter((entry) => entry.isDirectory())
        .filter((entry) => !entry.name.startsWith("."))
        .map((entry) => ({
            name: entry.name,
            path: path.join(basePath, entry.name),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    const files = entries
        .filter((entry) => entry.isFile())
        .filter((entry) => SUPPORTED_AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
        .map((entry) => {
            const fullPath = path.join(basePath, entry.name);
            return {
                name: entry.name,
                path: fullPath,
                title: path.basename(entry.name, path.extname(entry.name)),
                artist: null,
                bpm: null,
                durationSeconds: null,
                hotCues: [],
                waveform: null,
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    const parent = path.resolve(basePath) === systemRoot ? null : path.dirname(basePath);
    const data = { path: basePath, parent, directories, files };
    if (mtimeMs !== null) {
        directoryCache.set(basePath, { mtimeMs, data });
    }
    return data;
};

module.exports = () => {
    ipcMain.handle("ping-engine", () => {
        return engine.ping();
    });

    ipcMain.handle("lighting:ping", () => {
        return lightingEngine.ping();
    });

    ipcMain.handle("engine:get-decks", () => {
        return engine.getDecks();
    });

    ipcMain.handle("engine:get-state", () => {
        return engine.getState();
    });

    ipcMain.handle("engine:get-deck", (_, deckId) => {
        const id = Number(deckId);
        if (!id || id < 1 || id > 6) {
            throw new Error("Invalid deck id");
        }
        return engine.getDeck(id);
    });

    ipcMain.handle("engine:load-deck", (_, { deckId, filePath }) => {
        const id = Number(deckId);
        if (!id || id < 1 || id > 6) {
            throw new Error("Invalid deck id");
        }

        const resolvedPath = resolveFilePath(filePath);
        if (!resolvedPath) {
            throw new Error("File path is required");
        }

        engine.loadTrack(id, resolvedPath);
        let metadata = null;
        try {
            metadata = getTrackMetadata(resolvedPath);
        } catch (error) {
            console.warn("[metadata] Failed to read track after load", error);
        }
        deckMetadataStore.set(id, metadata ? { ...metadata, path: resolvedPath } : null);
        const decks = engine.getDecks();
        broadcastEngineState();
        return decks;
    });

    ipcMain.handle("engine:toggle-playback", (_, deckId) => {
        const id = Number(deckId);
        if (!id || id < 1 || id > 6) {
            throw new Error("Invalid deck id");
        }
        const deckState = engine.toggleDeckPlayback(id);
        broadcastEngineState();
        return deckState;
    });

    ipcMain.handle("engine:clear-deck", (_, deckId) => {
        const id = Number(deckId);
        if (!id || id < 1 || id > 6) {
            throw new Error("Invalid deck id");
        }
        const deckState = engine.clearDeck(id);
        deckMetadataStore.delete(id);
        broadcastEngineState();
        return deckState;
    });

    ipcMain.handle("engine:set-deck-volume", (_, payload) => {
        const id = Number(payload?.deckId);
        const volume = Number(payload?.volume);
        if (!id || id < 1 || id > 6) {
            throw new Error("Invalid deck id");
        }
        if (!Number.isFinite(volume)) {
            throw new Error("Invalid volume value");
        }
        const normalized = Math.max(0, Math.min(1, volume));
        const deckState = engine.setDeckVolume(id, normalized);
        broadcastEngineState();
        return deckState;
    });

    ipcMain.handle("engine:set-deck-position", (_, payload) => {
        const id = Number(payload?.deckId);
        const positionSeconds = Number(payload?.positionSeconds);
        if (!id || id < 1 || id > 6) {
            throw new Error("Invalid deck id");
        }
        if (!Number.isFinite(positionSeconds) || positionSeconds < 0) {
            throw new Error("Invalid position value");
        }
        const deckState = engine.setDeckPosition(id, positionSeconds);
        broadcastEngineState();
        return deckState;
    });

    ipcMain.handle("engine:set-deck-pitch", (_, payload) => {
        const id = Number(payload?.deckId);
        const pitch = Number(payload?.pitchPercent);
        if (!id || id < 1 || id > 6) {
            throw new Error("Invalid deck id");
        }
        if (!Number.isFinite(pitch)) {
            throw new Error("Invalid pitch value");
        }
        const deckState = engine.setDeckPitch(id, pitch);
        broadcastEngineState();
        return deckState;
    });

    ipcMain.handle("engine:set-deck-eq", (_, payload) => {
        const id = Number(payload?.deckId);
        const low = Number(payload?.lowDb);
        const mid = Number(payload?.midDb);
        const high = Number(payload?.highDb);
        if (!id || id < 1 || id > 6) {
            throw new Error("Invalid deck id");
        }
        if (![low, mid, high].every((v) => Number.isFinite(v))) {
            throw new Error("Invalid EQ values");
        }
        const deckState = engine.setDeckEq(id, low, mid, high);
        broadcastEngineState();
        return deckState;
    });

    ipcMain.handle("browser:list-directories", async (_, targetPath) => {
        try {
            return await listDirectories(targetPath);
        } catch (error) {
            throw new Error(`Failed to read directory: ${(error && error.message) || "unknown error"}`);
        }
    });

    ipcMain.handle("metadata:get-track", (_, filePath) => {
        const resolvedPath = resolveFilePath(filePath);
        if (!resolvedPath) {
            throw new Error("File path is required");
        }
        return getTrackMetadataAsync(resolvedPath);
    });

    ipcMain.handle("metadata:update-track", (_, payload) => {
        if (!payload || !payload.filePath) {
            throw new Error("filePath is required");
        }
        const resolvedPath = resolveFilePath(payload.filePath);
        if (!resolvedPath) {
            throw new Error("Unable to resolve file path");
        }
        const updates = payload.updates || payload.metadata;
        if (!updates) {
            throw new Error("No metadata updates provided");
        }
        return updateTrackMetadata(resolvedPath, updates);
    });

    ipcMain.handle("deck:get-track-metadata", (_, deckId) => {
        const id = Number(deckId);
        if (!id || id < 1 || id > 6) {
            throw new Error("Invalid deck id");
        }
        return deckMetadataStore.get(id) ?? null;
    });

    ipcMain.handle("config:get", () => {
        return loadConfig();
    });

    ipcMain.handle("config:get-locale", () => {
        const config = loadConfig();
        const strings = loadLocale(config.language);
        return { language: config.language, strings };
    });

    ipcMain.handle("lighting:create-scene", async (_, sceneName) => {
        const name = typeof sceneName === "string" ? sceneName.trim() : "";
        if (!name) {
            throw new Error("Scene name is required");
        }
        const created = createScene(name);
        try {
            const current = loadConfig();
            const dir = lightingScenesDir();
            const next = {
                ...CONFIG_DEFAULTS,
                ...current,
                lighting: {
                    ...(current?.lighting || CONFIG_DEFAULTS.lighting),
                    path: created?.path,
                    dir,
                },
            };
            await fsp.writeFile(configPath, JSON.stringify(next, null, 2), "utf-8");
        } catch (err) {
            console.warn("[lighting:create-scene] failed to persist config", err);
        }
        return created;
    });

    ipcMain.handle("lighting:list-scenes", async () => {
        try {
            return listScenes();
        } catch (err) {
            console.warn("[lighting:list-scenes] failed", err);
            return [];
        }
    });

    ipcMain.handle("lighting:get-scenes-dir", async () => {
        return lightingScenesDir();
    });

    ipcMain.handle("lighting:read-scene", async (_event, targetPath) => {
        try {
            const input = typeof targetPath === "string" && targetPath.trim() ? targetPath : undefined;
            return readScene(input);
        } catch (err) {
            console.warn("[lighting:read-scene] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:set-active", async (_event, targetPath) => {
        if (!targetPath || typeof targetPath !== "string") {
            throw new Error("Scene path is required");
        }
        try {
            const meta = setActiveScene(targetPath);
            return meta;
        } catch (err) {
            console.warn("[lighting:set-active] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:get-active", async () => {
        try {
            return getActiveScene();
        } catch (err) {
            console.warn("[lighting:get-active] failed", err);
            return null;
        }
    });

    ipcMain.handle("lighting:new-device", () => {
        try {
            return createDeviceTemplate();
        } catch (err) {
            console.warn("[lighting:new-device] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:add-device", async (_event, data) => {
        try {
            const input = typeof data?.path === "string" && data?.path.trim() ? data?.path : undefined;
            const deviceTypeId =
                typeof data?.device_type_id === "string"
                    ? data.device_type_id
                    : typeof data?.deviceTypeId === "string"
                        ? data.deviceTypeId
                        : undefined;
            return addDeviceToScene(input, data?.device_type, deviceTypeId);
        } catch (err) {
            console.warn("[lighting:add-device] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:delete-device", async (_event, data) => {
        const deviceId = data?.deviceId;
        const path = typeof data?.path === "string" && data?.path.trim() ? data?.path : undefined;
        if (typeof deviceId !== "string" || !deviceId.trim()) {
            throw new Error("deviceId is required");
        }
        try {
            return deleteDeviceFromScene(path, deviceId);
        } catch (err) {
            console.warn("[lighting:delete-device] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:set-device-channel", async (_event, payload) => {
        const deviceId = payload?.deviceId;
        const path = typeof payload?.path === "string" && payload.path.trim() ? payload.path : undefined;
        const channel =
            payload?.channel === null || payload?.channel === undefined
                ? null
                : Number(payload.channel);
        if (typeof deviceId !== "string" || !deviceId.trim()) {
            throw new Error("deviceId is required");
        }
        if (channel !== null && (!Number.isFinite(channel) || channel < 0)) {
            throw new Error("channel must be a non-negative number or null");
        }
        try {
            return setDeviceChannel(path, deviceId, channel === null ? null : Math.floor(channel));
        } catch (err) {
            console.warn("[lighting:set-device-channel] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:set-device-meta", async (_event, payload) => {
        console.log("[lighting:set-device-meta] incoming payload:", JSON.stringify(payload));
        const deviceId = payload?.deviceId;
        const path = typeof payload?.path === "string" && payload.path.trim() ? payload.path : undefined;
        const name = typeof payload?.name === "string" ? payload.name : undefined;
        const enabled =
            payload?.enabled === undefined || payload?.enabled === null
                ? undefined
                : Boolean(payload.enabled);
        const deviceType = typeof payload?.deviceType === "string" ? payload.deviceType : undefined;
        const deviceTypeId =
            typeof payload?.deviceTypeId === "string"
                ? payload.deviceTypeId
                : typeof payload?.device_type_id === "string"
                    ? payload.device_type_id
                    : undefined;
        const channels = Array.isArray(payload?.channels) ? payload.channels : undefined;
        if (typeof deviceId !== "string" || !deviceId.trim()) {
            throw new Error("deviceId is required");
        }
        const x = payload?.x === undefined || payload?.x === null ? undefined : Number(payload.x);
        const y = payload?.y === undefined || payload?.y === null ? undefined : Number(payload.y);
        const rawRotation =
            payload?.rotation === undefined || payload?.rotation === null
                ? undefined
                : Number(payload.rotation);
        const rotation = rawRotation === undefined || Number.isFinite(rawRotation) ? rawRotation : undefined;
        const rawBeam =
            payload?.beamHeight === undefined || payload?.beamHeight === null
                ? payload?.beam_height === undefined || payload?.beam_height === null
                    ? undefined
                    : Number(payload.beam_height)
                : Number(payload.beamHeight);
        const beamHeight = rawBeam === undefined || Number.isFinite(rawBeam) ? rawBeam : undefined;
        const folderId =
            typeof payload?.folderId === "string"
                ? payload.folderId
                : typeof payload?.folder_id === "string"
                    ? payload.folder_id
                    : undefined;
        try {
            return setDeviceMeta(
                path,
                deviceId,
                name,
                enabled,
                deviceType,
                deviceTypeId,
                channels,
                x,
                y,
                rotation,
                beamHeight,
                folderId,
            );
        } catch (err) {
            console.warn("[lighting:set-device-meta] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:set-device-types", async (_event, payload) => {
        const path = typeof payload?.path === "string" && payload.path.trim() ? payload.path : undefined;
        const deviceTypes = Array.isArray(payload?.deviceTypes)
            ? payload.deviceTypes
            : Array.isArray(payload?.device_types)
                ? payload.device_types
                : [];
        try {
            const scene = setSceneDeviceTypes(path, deviceTypes);
            try {
                flushSceneWrites?.();
            } catch (err) {
                console.warn("[lighting:flush-scene-writes] failed", err);
            }
            return scene;
        } catch (err) {
            console.warn("[lighting:set-device-types] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:set-device-folders", async (_event, payload) => {
        const path = typeof payload?.path === "string" && payload.path.trim() ? payload.path : undefined;
        const folders = Array.isArray(payload?.deviceFolders)
            ? payload.deviceFolders
            : Array.isArray(payload?.device_folders)
                ? payload.device_folders
                : [];
        const normalizedFolders = folders.map((folder) => {
            if (!folder || typeof folder !== "object") return folder;
            const next = { ...folder };
            const parentRaw = folder.parentId ?? folder.parent_id ?? null;
            if (typeof parentRaw === "string" && parentRaw.trim()) {
                next.parentId = parentRaw.trim();
            } else {
                delete next.parentId;
                delete next.parent_id;
            }
            return next;
        });
        try {
            const scene = setSceneDeviceFolders(path, normalizedFolders);
            try {
                flushSceneWrites?.();
            } catch (err) {
                console.warn("[lighting:flush-scene-writes] failed", err);
            }
            return scene;
        } catch (err) {
            console.warn("[lighting:set-device-folders] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:set-trusses", async (_event, payload) => {
        const path = typeof payload?.path === "string" && payload.path.trim() ? payload.path : undefined;
        const trusses = Array.isArray(payload?.decorations)
            ? payload.decorations
            : Array.isArray(payload?.trusses)
                ? payload.trusses
                : [];
        try {
            return setSceneTrusses(path, trusses);
        } catch (err) {
            console.warn("[lighting:set-trusses] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:set-layout-unit", async (_event, payload) => {
        const path = typeof payload?.path === "string" && payload.path.trim() ? payload.path : undefined;
        const unit = typeof payload?.unit === "string" ? payload.unit : "";
        if (!path) {
            throw new Error("Scene path is required");
        }
        if (!unit) {
            throw new Error("Layout unit is required");
        }
        try {
            return setSceneLayoutUnit(path, unit);
        } catch (err) {
            console.warn("[lighting:set-layout-unit] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:set-cues", async (_event, payload) => {
        const path = typeof payload?.path === "string" && payload.path.trim() ? payload.path : undefined;
        const cues = Array.isArray(payload?.cues) ? payload.cues : [];
        const smoothRaw = payload?.cueSmoothMs ?? payload?.cue_smooth_ms ?? payload?.cueSmooth;
        const smoothNumber =
            smoothRaw === undefined || smoothRaw === null ? undefined : Number(smoothRaw);
        const cueSmoothMs =
            smoothNumber !== undefined && Number.isFinite(smoothNumber)
                ? Math.max(0, Math.round(smoothNumber))
                : undefined;
        try {
            return setSceneCues(path, cues, cueSmoothMs);
        } catch (err) {
            console.warn("[lighting:set-cues] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:undo-scene", async (_event, targetPath) => {
        const path = typeof targetPath === "string" && targetPath.trim() ? targetPath : undefined;
        try {
            return undoScene(path);
        } catch (err) {
            console.warn("[lighting:undo-scene] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:get-dmx-value", async (_event, channel) => {
        return getDmxValue(channel);
    });

    ipcMain.handle("lighting:set-dmx-value", async (_event, payload) => {
        const channel = Number(payload?.channel);
        const value = Number(payload?.value);
        return setDmxValue(channel, value);
    });

    ipcMain.handle("lighting:get-dmx-universe", async () => {
        return getDmxUniverse();
    });

    ipcMain.handle("lighting:list-device-types", async () => {
        try {
            return listDeviceTypes();
        } catch (err) {
            console.warn("[lighting:list-device-types] failed", err);
            throw err;
        }
    });

    ipcMain.handle("lighting:open-scenes-dir", async () => {
        const dir = lightingScenesDir();
        try {
            await shell.openPath(dir);
        } catch (err) {
            console.warn("[lighting:open-scenes-dir] failed", err);
            throw err;
        }
        return dir;
    });

    // loadTestDeck();
    broadcastEngineState();
};
