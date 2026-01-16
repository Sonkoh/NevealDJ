# NevealDJ Sound Engine

Rust audio engine used directly by the Tauri backend.

## What it does
- Playback engine for up to 6 decks (Rodio-based).
- BPM analysis and waveform generation (FFT) with band energy.
- Metadata read/write (Lofty) and hot cues support.

## Build
```bash
cd sound_engine
cargo build --release
```

## Files
- `src/`: Rust sources (engine, analysis, deck logic).
- `Cargo.toml`: crate config (`nevealdj_sound_engine`).

## Notes
- Requires a Rust toolchain (edition 2021).
- Used by the Tauri backend in `ui/src-tauri/`.
