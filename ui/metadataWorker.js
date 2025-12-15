const { parentPort } = require("node:worker_threads");
const { getTrackMetadata } = require("../sound_engine");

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
