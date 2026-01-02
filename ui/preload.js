const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nevealdj', {
  ping: () => ipcRenderer.invoke('ping-engine'),
  expandWindow: (payload) => ipcRenderer.send('ui:expand-window', payload),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  restoreWindow: () => ipcRenderer.invoke('window:restore'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  getWindowState: () => ipcRenderer.invoke('window:get-state'),
  onWindowState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('window:state', listener);
    return () => {
      ipcRenderer.removeListener('window:state', listener);
    };
  },
  onOpenFile: (callback) => {
    const listener = (_event, filePath) => callback(filePath);
    ipcRenderer.on('app:open-file', listener);
    return () => {
      ipcRenderer.removeListener('app:open-file', listener);
    };
  },
  getDecks: () => ipcRenderer.invoke('engine:get-decks'),
  getState: () => ipcRenderer.invoke('engine:get-state'),
  getDeck: (deckId) => ipcRenderer.invoke('engine:get-deck', deckId),
  loadDeck: (deckId, filePath) => ipcRenderer.invoke('engine:load-deck', { deckId, filePath }),
  toggleDeckPlayback: (deckId) => ipcRenderer.invoke('engine:toggle-playback', deckId),
  setDeckVolume: (deckId, volume) => ipcRenderer.invoke('engine:set-deck-volume', { deckId, volume }),
  setDeckPitch: (deckId, pitchPercent) => ipcRenderer.invoke('engine:set-deck-pitch', { deckId, pitchPercent }),
  setDeckPosition: (deckId, positionSeconds) =>
    ipcRenderer.invoke('engine:set-deck-position', { deckId, positionSeconds }),
  setDeckEq: (deckId, lowDb, midDb, highDb) =>
    ipcRenderer.invoke('engine:set-deck-eq', { deckId, lowDb, midDb, highDb }),
  clearDeck: (deckId) => ipcRenderer.invoke('engine:clear-deck', deckId),
  listDirectories: (targetPath) => ipcRenderer.invoke('browser:list-directories', targetPath),
  getTrackMetadata: (filePath) => ipcRenderer.invoke('metadata:get-track', filePath),
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (config) => ipcRenderer.invoke('config:set', config),
  setConfig: (config) => ipcRenderer.invoke('config:set', config),
  getLocale: () => ipcRenderer.invoke('config:get-locale'),
  getDeckTrackMetadata: (deckId) => ipcRenderer.invoke('deck:get-track-metadata', deckId),
  lightingPing: () => ipcRenderer.invoke('lighting:ping'),
  createLightingScene: (name) => ipcRenderer.invoke('lighting:create-scene', name),
  listLightingScenes: () => ipcRenderer.invoke('lighting:list-scenes'),
  getLightingScenesDir: () => ipcRenderer.invoke('lighting:get-scenes-dir'),
  readLightingScene: (path) => ipcRenderer.invoke('lighting:read-scene', path),
  createLightingDevice: () => ipcRenderer.invoke('lighting:new-device'),
  addLightingDevice: (path, device_type, device_type_id) =>
    ipcRenderer.invoke('lighting:add-device', { path, device_type, device_type_id }),
  deleteLightingDevice: ({ path, deviceId }) => ipcRenderer.invoke('lighting:delete-device', { path, deviceId }),
  setActiveLightingScene: (path) => ipcRenderer.invoke('lighting:set-active', path),
  getActiveLightingScene: () => ipcRenderer.invoke('lighting:get-active'),
  openLightingScenesDir: () => ipcRenderer.invoke('lighting:open-scenes-dir'),
  listLightingDeviceTypes: () => ipcRenderer.invoke('lighting:list-device-types'),
  setLightingDeviceChannel: ({ path, deviceId, channel }) =>
    ipcRenderer.invoke('lighting:set-device-channel', { path, deviceId, channel }),
  setLightingDeviceMeta: ({ path, deviceId, name, enabled, deviceType, deviceTypeId, channels, x, y, rotation, beamHeight, folderId }) =>
    ipcRenderer.invoke('lighting:set-device-meta', { path, deviceId, name, enabled, deviceType, deviceTypeId, channels, x, y, rotation, beamHeight, folderId }),
  setLightingDeviceTypes: ({ path, deviceTypes }) =>
    ipcRenderer.invoke('lighting:set-device-types', { path, deviceTypes }),
  setLightingDeviceFolders: ({ path, deviceFolders }) =>
    ipcRenderer.invoke('lighting:set-device-folders', { path, deviceFolders }),
  setLightingTrusses: ({ path, trusses }) =>
    ipcRenderer.invoke('lighting:set-trusses', { path, trusses }),
  setLightingSceneLayoutUnit: ({ path, unit }) =>
    ipcRenderer.invoke('lighting:set-layout-unit', { path, unit }),
  setLightingCues: ({ path, cues, cueSmoothMs }) =>
    ipcRenderer.invoke('lighting:set-cues', { path, cues, cueSmoothMs }),
  undoLightingScene: (path) => ipcRenderer.invoke('lighting:undo-scene', path),
  getDmxValue: (channel) => ipcRenderer.invoke('lighting:get-dmx-value', channel),
  setDmxValue: (channel, value) => ipcRenderer.invoke('lighting:set-dmx-value', { channel, value }),
  getDmxUniverse: () => ipcRenderer.invoke('lighting:get-dmx-universe'),
  subscribeToEngineState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('engine:state', listener);
    return () => {
      ipcRenderer.removeListener('engine:state', listener);
    };
  },
});
