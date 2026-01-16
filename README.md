# NevealDJ (Monorepo)

DJ + Lighting application built with a Tauri v2 desktop shell and a React/Vite UI, backed by Rust engines for audio and lighting. Supports multi-window decks, BPM/metadata analysis, waveform visualization, lighting scenes/DMX, and configurable mixer views.

## What's inside
- `ui/`: Tauri v2 + React/Vite UI (deck view, mixer, browser, waveforms, lighting workspace). See `ui/README.md`.
- `sound_engine/`: Rust audio engine (playback, BPM/waveform analysis, metadata). See `sound_engine/README.md`.
- `lighting_engine/`: Rust lighting engine (scenes, devices, DMX universe, cues/layouts).
- `ui/config/`: App config + locales (JSON). `app-config.json` is generated at runtime.

## Quick start (UI)
```bash
cd ui
npm install
npm run dev           # Vite renderer
# in another terminal
npm run tauri -- dev  # start Tauri app
```

## Quick start (Rust engine)
```bash
cd sound_engine
cargo build --release
```

## Configuration
- `ui/config/app-config.example.json`: tracked example.
- `ui/config/app-config.json`: generated/normalized at runtime (git-ignored). Controls `language` and mixer deck count.
- Locales live in `ui/config/locales/*.json` (`app.name`, labels, etc.).

## Contributing
- UI: TypeScript/React + Tailwind, driven by Tauri commands.
- Sound: Rust (Rodio/Symphonia/Lofty) for playback + analysis.
- Lighting: Rust engine for DMX and scene persistence.

More details in the sub-READMEs. Enjoy the mix.
