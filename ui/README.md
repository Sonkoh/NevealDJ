# NevealDJ UI

Tauri v2 + React/Vite front-end with a Rust backend (sound_engine + lighting_engine). Custom topbar with Windows Snap Layout hover (via tauri-plugin-decorum).

## Features
- Dual/multi decks with play/pause, pitch, BPM/duration, waveform seek.
- Mixer with per-deck volume and configurable visible deck count.
- Browser with folder tree, async metadata fetch, mini wave previews, and global error banner.
- Waveform renderer (FFT-based bands + intensity) with smooth animation and seek handle.
- Lighting mode: scenes, devices, DMX universe, cues, layout units, and scene folders.
- Multi-window: decks can open in their own window.
- i18n: UI strings and app title from locale files.

## Install & run
```bash
cd ui
npm install
npm run dev           # Vite dev server (renderer)
# In another shell:
npm run tauri -- dev  # start Tauri app
```

## Build
```bash
cd ui
npm run build
```

## Configuration
- Example (tracked): `config/app-config.example.json`
- Runtime (auto-generated, git-ignored): `config/app-config.json`
  - `language`: "en" or any locale in `config/locales/`
  - `mixer.visibleDeckCount`: decks shown in mixer (max 6)
- Locales: `config/locales/*.json` (`app.name`, labels, errors, etc.).

## Notes
- The Tauri backend lives in `src-tauri/` and talks directly to the Rust engines.
- `app-config.json` is normalized on startup; edit the example to share defaults.

Enjoy the mix.
