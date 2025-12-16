const { parentPort } = require("node:worker_threads");
const path = require("node:path");
const fs = require("node:fs");

const resolveEngineModule = () => {
    const packaged = path.join(__dirname, "sound_engine", "index.js");
    const dev = path.join(__dirname, "..", "sound_engine", "index.js");
    if (fs.existsSync(packaged)) return packaged;
    return dev;
};

const { getTrackMetadata } = require(resolveEngineModule());

parentPort.on("message", (msg) => {
    const { id, filePath } = msg || {};
    if (!id || !filePath) return;
    try {
        const result = getTrackMetadata(filePath);
        parentPort.postMessage({ id, result });
    } catch (error) {
        parentPort.postMessage({ id, error: (error && error.message) || String(error) });
    }
});
