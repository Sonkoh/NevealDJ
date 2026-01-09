const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const { loadConfig, loadLocale, defaults: DEFAULTS, configPath } = require('./config');
const fs = require('node:fs');

const isSceneFilePath = (filePath) => {
  if (!filePath || typeof filePath !== 'string') return false;
  const lower = filePath.toLowerCase();
  return (
    lower.endsWith('.nveal') ||
    lower.endsWith('.nveal.json') ||
    lower.endsWith('.nval') ||
    lower.endsWith('.nval.json')
  );
};

const extractScenePathFromArgs = (args) => {
  if (!Array.isArray(args)) return null;
  for (const arg of args) {
    if (!arg || typeof arg !== 'string') continue;
    if (arg.startsWith('-')) continue;
    if (isSceneFilePath(arg)) return arg;
  }
  return null;
};

let mainWindow = null;
let pendingOpenScenePath = null;

const dispatchOpenScene = (filePath) => {
  if (!isSceneFilePath(filePath)) return;
  if (!mainWindow || mainWindow.isDestroyed()) {
    pendingOpenScenePath = filePath;
    return;
  }
  if (mainWindow.webContents.isLoading()) {
    pendingOpenScenePath = filePath;
    return;
  }
  mainWindow.webContents.send('app:open-file', filePath);
};

const loadAppStrings = () => {
  try {
    const config = loadConfig();
    const locale = loadLocale(config.language);
    return {
      appName: locale['app.name'] || 'NevealDJ',
      deckLabel: locale['deck.label'] || 'Deck',
    };
  } catch (error) {
    console.warn('[main] Failed to load locale for title', error);
    alert('[main] Failed to load locale for title', error);
    return {
      appName: 'NevealDJ',
      deckLabel: 'Deck',
    };
  }
};

function createWindow() {
  const strings = loadAppStrings();
  const isMac = process.platform === 'darwin';
  const win = new BrowserWindow({
    width: 1200,
    minWidth: 1200,
    minHeight: 550,
    height: 800,
    frame: false,
    fullscreenable: isMac,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    title: strings.appName,
    titleBarStyle: 'hidden',
    icon: './public/icon.png'
  });

  win.loadFile(path.join(__dirname, 'dist', 'index.html'));
  try {
    win.setFullScreen(false);
    if (!isMac) {
      win.setFullScreenable(false);
    }
  } catch (error) {
    console.warn('[main] Failed to disable fullscreen', error);
  }
  win.webContents.on('did-finish-load', () => {
    if (pendingOpenScenePath) {
      const filePath = pendingOpenScenePath;
      pendingOpenScenePath = null;
      dispatchOpenScene(filePath);
    }
  });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = typeof input.key === 'string' ? input.key.toLowerCase() : '';
    const isToggleDevTools =
      input.key === 'F12' ||
      (input.control && input.shift && key === 'i') ||
      (input.meta && input.alt && key === 'i');
    if (!isToggleDevTools) return;
    event.preventDefault();
    try {
      win.webContents.toggleDevTools();
    } catch (error) {
      console.warn('[main] Failed to toggle devtools', error);
    }
  });
  const emitWindowState = () => {
    win.webContents.send("window:state", {
      isMaximized: win.isMaximized(),
      isMinimized: win.isMinimized(),
      isFullScreen: win.isFullScreen(),
    });
  };
  win.on("maximize", emitWindowState);
  win.on("unmaximize", emitWindowState);
  win.on("minimize", emitWindowState);
  win.on("restore", emitWindowState);
  win.on("enter-full-screen", emitWindowState);
  win.on("leave-full-screen", emitWindowState);
  win.on("ready-to-show", emitWindowState);
  mainWindow = win;
}

function createDeckWindow(payload, sender) {
  const strings = loadAppStrings();
  const rect = payload?.rect;
  if (!rect) {
    return;
  }

  const width = Math.max(200, Math.round(rect.width || 0));
  const height = Math.max(120, Math.round(rect.height || 0));
  const deckId = payload?.id !== undefined ? String(payload.id) : undefined;
  const cursor = payload?.cursor;

  const parent = sender ? BrowserWindow.fromWebContents(sender) : undefined;

  const deckWindow = new BrowserWindow({
    width,
    height,
    minWidth: 240,
    minHeight: 120,
    useContentSize: true,
    parent,
    autoHideMenuBar: true,
    title: deckId ? `${strings.deckLabel} ${deckId}` : strings.deckLabel,
    x: cursor ? Math.round(cursor.x) : undefined,
    y: cursor ? Math.round(cursor.y) : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const params = new URLSearchParams({ view: 'deck' });
  if (deckId) {
    params.set('deckId', deckId);
  }

  deckWindow.loadFile(path.join(__dirname, 'dist', 'index.html'), {
    search: `?${params.toString()}`,
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const filePath = extractScenePathFromArgs(argv);
    if (filePath) {
      dispatchOpenScene(filePath);
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (!isSceneFilePath(filePath)) return;
  dispatchOpenScene(filePath);
});

app.whenReady().then(() => {
  createWindow();
  const bootScene = extractScenePathFromArgs(process.argv);
  if (bootScene) {
    dispatchOpenScene(bootScene);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

require("./endpoints")();

ipcMain.handle('config:set', async (_event, partial) => {
  try {
    const current = loadConfig();
    const next = {
      ...current,
      ...partial,
      mixer: {
        ...(current.mixer || DEFAULTS.mixer),
        ...(partial?.mixer || {}),
      },
      lighting: {
        ...(current.lighting || DEFAULTS.lighting),
        ...(partial?.lighting || {}),
      },
    };
    fs.writeFileSync(configPath, JSON.stringify(next, null, 2));
    return next;
  } catch (error) {
    console.error('[config:set] failed', error);
    throw error;
  }
});

ipcMain.on('ui:expand-window', (event, payload) => {
  try {
    createDeckWindow(payload, event.sender);
  } catch (error) {
    console.error('Failed to open deck window', error);
  }
});

ipcMain.handle('window:minimize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return false;
  if (win.isFullScreen()) return false;
  if (!win.isMinimized()) {
    win.minimize();
  }
  return true;
});

ipcMain.handle('window:maximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return false;
  if (process.platform === 'darwin') {
    if (!win.isFullScreen()) {
      win.setFullScreen(true);
    }
    return true;
  }
  if (!win.isMaximized()) {
    win.maximize();
  }
  return true;
});

ipcMain.handle('window:restore', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return false;
  if (process.platform === 'darwin' && win.isFullScreen()) {
    win.setFullScreen(false);
    return true;
  }
  if (win.isMinimized()) {
    win.restore();
  } else if (win.isMaximized()) {
    win.unmaximize();
  } else {
    win.restore();
  }
  return true;
});

ipcMain.handle('window:close', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return false;
  win.close();
  app.quit();
  return true;
});

ipcMain.handle('window:get-state', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return null;
  return {
    isMaximized: win.isMaximized(),
    isMinimized: win.isMinimized(),
    isFullScreen: win.isFullScreen(),
  };
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
