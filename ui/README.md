# NevealDJ UI

Electron + React/Vite front-end. Two virtual decks, mixer, waveform visualizer, async metadata/BPM analysis (via Rust engine), and multi-window support for popping out individual decks.

## Features
- Dual decks with play/pause, pitch fader, BPM/duration, waveform seek.
- Mixer with per-deck volume faders (visible decks configurable in config).
- Browser with folder tree, async metadata fetch, mini wave previews, and global error banner.
- Waveform renderer (FFT-based bands + intensity) with smooth animation and seek handle.
- Multi-window: decks can open in their own Electron window.
- i18n: UI strings and app title come from locale files.

## Install & run
```bash
cd ui
npm install
npm run dev           # Vite dev server (renderer)
# In another shell:
npm run electron:dev  # start Electron if configured
```

## Build
```bash
cd ui
npm run build
```

## Configuration
- Example (tracked): `config/app-config.example.json`
- Runtime (auto-generated, git-ignored): `config/app-config.json`
  - `language`: `"en"` or any locale in `config/locales/`
  - `mixer.visibleDeckCount`: decks shown in mixer (max 6)
- Locales: `config/locales/*.json` (`app.name`, labels, errors, etc.). Add your own language and set `language` accordingly.

## Notes
- Requires the native `sound_engine` addon to be built/available for IPC calls (BPM/analysis/playback).
- `app-config.json` is normalized on startup; edit the example to share defaults.

Enjoy the mix. 🎚️🎛️🎚️
