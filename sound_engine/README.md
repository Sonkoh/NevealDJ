# NevealDJ Sound Engine

Rust audio engine compiled as an N-API module for the Electron/React UI.

## What it does
- Playback engine for up to 6 decks (Rodio-based).
- BPM analysis and waveform generation (SFFT/FFT) with band energy.
- Metadata read/write (Lofty) and hot cues support.
- Exposes a JS binding consumed by the UI via `endpoints.js`.

## Build
Using the npm wrapper (builds the N-API addon):
```bash
cd sound_engine
npm install      # installs deps and builds native addon
npm run build    # rebuilds release
```

Direct Cargo (useful for native debug/release):
```bash
cd sound_engine
cargo build --release
```

## Files
- `src/` — Rust sources (engine, analysis, deck logic).
- `index.node` — built N-API binary (created by build).
- `index.js`/`index.d.ts` — JS wrapper and types for the addon.
- `Cargo.toml` — crate config (`nevealdj_sound_engine`).

## Notes
- Requires a Rust toolchain (edition 2021) and Node.js headers via napi for your platform.
- The Electron UI loads this module via `require("../sound_engine")` inside `ui/endpoints.js`.
- Keep `index.node` platform-specific binaries out of git if you build on multiple platforms.
