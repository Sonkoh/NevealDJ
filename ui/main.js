const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const { loadConfig, loadLocale, defaults: DEFAULTS, configPath } = require('./config');
const fs = require('node:fs');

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
  const win = new BrowserWindow({
    width: 1200,
    minWidth: 1200,
    minHeight: 550,
    height: 800,
    fullscreen: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    title: strings.appName
  });

  win.loadFile(path.join(__dirname, 'dist', 'index.html'));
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

app.whenReady().then(() => {
  createWindow();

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

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
