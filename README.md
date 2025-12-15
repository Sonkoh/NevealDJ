# NevealDJ (Monorepo)

DJ application with a Rust audio engine (`sound_engine`) and an Electron + React/Vite frontend (`ui`). Supports multi-window decks, BPM/metadata analysis, waveform visualization, and configurable mixer views.

## What’s inside
- `ui/` — Electron renderer + preload + React/Tailwind UI (deck view, mixer, browser, waveforms). See `ui/README.md`.
- `sound_engine/` — Rust engine (N-API) for playback, BPM/waveform analysis, metadata read/write. See `sound_engine/README.md`.
- `files/` — Sample/fixture audio files (ignored in git by default).
- `build.sh` — Helper/build script (custom to this repo).

## Quick start (UI)
```bash
cd ui
npm install
npm run dev           # Vite renderer
# in another terminal
npm run electron:dev  # start electron (if configured)
```

## Quick start (Rust engine)
```bash
cd sound_engine
npm install          # builds native addon via napi
npm run build        # or `cargo build --release` for the Rust crate
```

## Configuration
- `ui/config/app-config.example.json` — tracked example.
- `ui/config/app-config.json` — generated/normalized at runtime (git-ignored). Controls `language` and mixer deck count.
- Locales live in `ui/config/locales/*.json` (`app.name`, labels, etc.).

## Contributing
- UI: TypeScript/React + Tailwind. Waveforms and metadata requests go through `preload` IPC to `endpoints.js`.
- Engine: Rust (Rodio/Symphonia/Lofty) compiled as N-API module.

More details in the sub-READMEs. Enjoy the mix. 🎚️🎛️🎚️
