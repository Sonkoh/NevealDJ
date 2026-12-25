# Neveal 3 — Architecture

Neveal 3 (internally the third generation: v1 and v2 are older versions on other branches) is a desktop **lighting (DMX) + screens** control application with a real-time 3D stage
visualizer. Users build a stage (truss, decks, LED screens, fixtures), patch real fixtures from the
Open Fixture Library, and program them with **semantic attributes** (colour, position in degrees,
strobe in Hz, gobos...) instead of 0-255 channels. Output goes to real fixtures through **USB-DMX
interfaces** (Enttec DMX USB Pro protocol and Enttec Open DMX / FTDI), optionally Art-Net/sACN.
Neveal is the **source** of DMX: there is NO DMX input.

v1 (Tauri + React + three.js) died on performance: every fixture was a real `THREE.SpotLight`
with its own materials + skinned FBX models, so 100 moving lights killed the GPU, and smoke was
hard to do. v2 is designed for **1000+ fixtures at 60 fps on a mid-range GPU (GTX 1660 / RTX 3060)**.

UI languages: Spanish (primary) and English, via `src/i18n`. UI style: macOS Monterey dark (flat opaque surfaces, no glass; frameless window with Windows-style buttons at the right; usable down to 640x480),
hybrid layout (dark, modern,
intuitive, but dense enough for big shows). Docked panels + optional floating windows + cue launcher grid.

**Out of scope now:** DJ/decks/Rekordbox, automation timeline, MIDI/OSC control. **Future** (keep
architecture ready): a tracklist is analysed ahead of time, the app auto-generates shows per track, and
at show time it syncs to the incoming audio. => the engine must be drivable by an external clock and
programmatic cue/effect triggers (all engine control goes through `ToEngine` messages, so a future
"show sequencer" can drive it exactly like the UI does). `Show.tracks` is reserved.

## Stack

| Layer | Tech |
|---|---|
| Desktop shell, DMX output, files, monitors | **Tauri 2** (Rust) — `src-tauri/` |
| UI | React 19 + zustand, plain CSS (CSS variables), no UI kit |
| Engine | TypeScript in a **dedicated Web Worker** (`src/engine/worker.ts`) |
| Visualizer | three.js r187 used as a thin WebGL2 wrapper with a **custom deferred pipeline** (`src/viz`) |
| Fixture library | Open Fixture Library (MIT) bundled in `public/library` by `scripts/build-library.mjs` |

Code rules:
- TypeScript strict. **All relative imports use explicit `.ts`/`.tsx` extensions** and `import type` for types
  (tsconfig `verbatimModuleSyntax`, `erasableSyntaxOnly`) — no TS `enum`, no parameter properties, no namespaces.
  This lets Node 24 run core/engine code directly (`node --test tests/...`) with type stripping.
- No new npm dependencies without need. Installed: react, react-dom, three, zustand, @tauri-apps/api,
  @tauri-apps/plugin-dialog. Do **not** run `npm install` of new packages yourself unless your task says so.
- Hot paths (engine tick, viz frame) must not allocate: typed arrays, preallocated scratch objects, no closures
  created per frame, no `Array.map` in loops, no React state per frame.
- Every user-visible string goes through `t()` with keys registered for `es` and `en`.

## Data model (contracts — do not change without updating every user)

- `src/core/attributes.ts` — logical attributes `A` (stride `L_STRIDE`=32) and visual state `V` (stride `V_STRIDE`=32).
- `src/core/profile/types.ts` — normalized `FixtureProfile` (parsed from OFL JSON), `VisualKind`, `Capability`...
- `src/core/layout.ts` — `buildLayout(fixtures, profiles)` => dense global **element** indices (element = fixture head or matrix pixel).
- `src/show/types.ts` — `Show` document (saved as `.neveal` JSON with embedded raw OFL profiles).
- `src/engine/protocol.ts` — main thread <-> engine worker messages.
- `src/viz/api.ts` — visualizer public API.
- `src/app/store.ts` — zustand store core API (show, undo/redo, selection, workspace).
- `src/i18n/index.ts` — `t()`, `useT()`, `registerMessages()`.

### Data flow

```
 UI (React) ──actions──> store (Show doc, programmer mirror) ──ToEngine msgs──> ENGINE WORKER (60 Hz)
                                                                                 │ merge: playbacks(HTP/LTP) + effects + programmer + highlight + pixelmap + GM
                                                                                 │ ENCODE logical -> DMX bytes (per fixture compiled channel plan)
                                                                                 │ DECODE DMX -> visual state (what the real fixture does)
                                            <──── frame {logical, visual, dmx} (transferables, recycled)
  main thread: viz.pushVisual(visual) | DMX bytes -> Rust (invoke raw bytes) -> USB/Art-Net thread | UI live values (throttled)
```

The visualizer consumes ONLY the decoded visual state => it shows what the real fixture would do with
that DMX (a colour-wheel-only fixture shows the wheel colour, a fixture without zoom keeps its fixed angle, etc).
The viz adds physics per frame: pan/tilt motor acceleration & max speed (scaled by `PTSpeed`), strobe phase,
gobo/prism rotation phase, halogen thermal dimming lag, colour-wheel transition.

### Codec (core/codec)
Compiled once per fixture at patch time into a flat "channel plan" (closures / small structs). Per tick:
- **Encode:** for each mode channel choose the best capability given the element's logical attributes
  (e.g. strobe>0 picks a `ShutterStrobe Strobe` range and interpolates Hz; `Gobo`=k picks the k-th Gobo `WheelSlot`;
  colour: additive emitters solved from target RGB (white extraction, amber/lime/UV), CMY subtractive, or nearest
  colour-wheel/ColorPreset slot when the fixture has no mixing; pan/tilt degrees -> 16-bit).
- **Decode:** per channel 256-entry (or range-searched for 16-bit) lookup -> capability -> visual contribution.

### Engine (src/engine)
- Programmer: dense `Float32Array values` + `Uint8Array mask` per element/attr, optional programmer fade.
- Cue lists (tracking): a cue's target state = merge of cues[0..k] (+releases). GO fades from current playback
  output to target with per-cue fade/delay; discrete attributes snap at 50% of the fade. Chases loop steps at a rate
  (BPM-syncable). Fader level scales HTP intensity contribution; LTP: last activated playback wins.
  Flash = temporary full level. Off fades out by `offFade`.
- Effects: waveform layers on attributes, phase spread over targets (order / X / Z / radial / random), blocks,
  groups, wings; rate in Hz or BPM-synced; `abs` or `rel` (relative to underlying value). Templates in
  `src/engine/templates.ts` (circle, figure 8, pan sweep, tilt wave, dimmer chase/sine/random, rainbow, colour chase,
  strobe random, ballyhoo, fly-out...).
- Merge order per tick: defaults -> playbacks (by activation order) -> playback effects -> programmer values ->
  programmer effects -> highlight -> pixel map -> grand master & blackout (intensity only).

### Visualizer (src/viz) — performance design
- **G-buffer pass** (MRT: albedo / normal / emissive + depth). All geometry is **instanced** & procedural:
  one `InstancedMesh` per (visual kind, part), e.g. moving-head base / yoke / head / lens. Per-frame CPU work is
  only writing instance matrices + per-instance colours into typed arrays.
- **Deferred spot lights**: every active beam is ONE instance of a cone volume mesh; the fragment shader reconstructs
  world position from depth, applies cone falloff, gobo (texture array), prism facets, distance attenuation, N·L
  into an HDR light buffer with additive blending. Cost ~ screen area of cones, not lights×pixels. No shadow maps.
- **Volumetric beams**: same instance data, half-resolution pass, analytic ray/cone intersection + short ray-march
  (8–16 steps) sampling a **3D haze density texture**, gobo pattern & prism visible in haze, depth-clipped
  against the scene. One draw call for all beams.
- **Haze / smoke**: low-res 3D density grid (e.g. 64×24×64) over the stage; smoke machines emit CPU particles that
  splat into the grid (jet, rise/fall, diffusion, decay); hazers raise a smooth background level; global `haze`
  setting adds ambient density. Uploaded as a `Data3DTexture` ≤ 30 Hz. A half-res fog pass makes smoke visible.
- **Lasers**: instanced thin additive ribbons, manually depth tested against the G-buffer depth, visible according
  to haze density.
- **LED screens**: emissive textured quads in the G-buffer (media texture per screen) + a few soft area-approx spot
  lights with the screen's average colour.
- Composite: HDR + volumetrics + bloom (dual-filter mip chain) + ACES tonemap + FXAA. Overlays (gizmo, selection,
  helpers) rendered last.
- Camera: orbit + **WASD/QE move** (level with the floor; with the right mouse button held, look and fly where you look; shift = fast), top/front/side presets, fixture POV.
- Picking: ray vs per-object OBB (CPU), marquee via projected positions.
- Quality presets scale render resolution, volumetric steps/resolution, bloom, haze grid.

### Screens / media (src/media)
Media engine on the main thread: media items (video/image/generators), banks of clips per screen, layers & FX,
renders per-screen canvases/textures for the viz (`setScreenSource`), fullscreen output windows on physical monitors
(Tauri WebviewWindow, route `#/output/<outputId>`, state synced over `BroadcastChannel`), and **pixel mapping**
(sample a screen/media at fixture pixel positions -> `pixelmap` engine message).
Screens are also patched as virtual fixtures (`neveal:led-screen` profile: dimmer, RGB tint, MediaClip, MediaSpeed,
MediaFx) so cues/effects control them like lights.

### Room planner (src/planner, src/app/planner.ts, src/ui/build/planner)
- `propose(doc, specs)` (pure): room + unpositioned inventory + goal -> scored `Proposal[]`. Each template lays out the focus
  area, builds lighting zones (own truss, else ceiling, else suggested truss), splits fixtures by affinity and is measured.
  Metrics are geometric estimates.
- `PLANS` in `layout.ts` lists the event layouts: zones, the zone that makes each one different (`key`) and the goals it suits.
  Staged goals never put lights around the audience. `propose` picks by score minus likeness to those already picked.
- Lasers go to the air (`HIGH`), at the top of vertical lines, and to the floor only when a layout has nothing else; never behind a speaker (`hidden`). `tests/planner/lasers.test.ts`.
- `oneTruss`: only the `one*` templates, every light on one truss, a second row standing on it; smoke stays on the floor and the rest is reported as unplaced.
- The draft lives in `show.planner` and is kept across undo/redo. `applyToShow` is one undo step and MOVES the fixtures of
  the previous proposal (`planner.applied`), so patch, groups and cues survive.

### Autoshow (src/auto, src/app/autoshow.ts, src/app/audioInput.ts, src/ui/auto)
- Runs in the engine worker as `Engine.base`, a layer drawn right after the defaults: cues and programmer always win; GM and blackout apply.
- PCM goes straight to the worker (AudioWorklet port, or WASAPI loopback blocks from `src-tauri/src/audio.rs`).
- `analyzer.ts` (100 Hz): bands, onsets, tempo, beat phase, bar. `ear.ts` (5 Hz): GRU trained by `scripts/autoshow` on synthetic
  labelled tracks: section, tension, drop, robotic, rhythmic... The input features must stay identical to the ones used in training.
- `director.ts`: long-term state (arc, reserve, fatigue, novelty, contrast, darkness), sections, drop reflex, scenes, palettes.
  `scene.ts`: scene invention / memory (repetition). `nets.ts`: PatternNet (a CPPN run per light) and TasteNet (learns from likes).
- `renderer.ts`: per-element patterns, darkness control loop, beam geometry in world space, whole-room flash limiter.
- Symmetry: `rig.twin` pairs lights across the middle; in a mirrored scene the right half copies level, colour and (reflected) target.
- Room light (`ambient`): a slow loop holds the mean level of the `filler` lights; it sits under the show and is not counted as "lit" by the darkness loop.
- Frame: stage object `area` (lines only, not pickable) -> `venue.area`; every target is clamped to it. `params.outdoor` = false forbids hung lights to aim up.
- Breaths (`director.listen`): learns on which beats the kick falls; when one is missing the show goes dark until it returns. Holes that repeat in the 8-bar phrase
  are anticipated on the beat. Two drops within 30 s need a build-up between them.
- Height of the beams (`lift` in `Renderer.aim`): every figure gives a height 0..1: edge of the stage, first to last rows of the audience, over their heads. Half of the sweeps nod.
- Repositioning (`Renderer.aim`): when the place a head looks at jumps (new scene, new phrase, new picture) it closes, travels in the dark and opens when it is there.
  Half of the pairs go at once and the rest one beat later. Slow glides may be seen, and so may the explosion of a drop.
- Drops (`drops.ts`): two stages. A candidate is the bass coming back within 4 dB of the usual level of the song after 4 s away; a logistic classifier looks at it
  at 0, 0.16, 0.36, 0.7 and 1.2 s, asking for less certainty each time. Trained on real music (`scripts/autoshow/drops-*`). The network never calls a drop: that gave
  21 false ones per hour on real songs. It only names the other sections, and `drops.full` corrects it (no break with the bass in, no groove without it). Build-ups that keep the
  kick have their own strict rule in `Director.frame`. When every band falls by the same amount the volume was turned down, and the levels are shifted.
- What comes next (`foresight.ts`, 5 Hz, after the ear): a small network looks at the next 16 bar lines and shares its certainty among them and "later" (`drop`, sums 1);
  `soon` is the part within 4 bars. A second one tells club music from songs (`club`). Trained with real songs, the future of each song being the teacher; it does not
  read what `ear.ts` says, because that made it worse. `Director.expect` announces only what `foresight` believes; `clues` (network, roll, phrase) still serves to recognise a hit.
  A drop needs `club`; when kick and bass fall where one was expected it is played at once. `rise` = certainty x nearness, and makes the build-up grow. In a drop
  `rage` keeps a floor for 31 beats while the bass is full.
- Energy (24 Dec 2026, after the user found the show dead with 50 lights). Measured on real drops: lit, flat and still for 30 % of the active music, up to 14 s in a row. Rules now:
  with a rhythm there is real black behind (`black` in the renderer: no beds, no room veil under 25 to 50 % ambient, no base light); `melt` belongs to calm music unless asked for 85 %;
  heads always lead or answer; the rows dance with the beat over the figure of the scene (`dance`: two beats per swing, sharp in a drop, under 85 degrees/s when lit in a groove);
  `Director.punctuate` cuts to black on the last beat of a phrase and the whole rig strikes on the next "1" (`slam`), also on every bar of a drop; the arc of the night starts at 85 %.
  Do not trade this for tidiness: `tests/auto/energy.test.ts` guards it.
- The book of the show (`src/auto/cues.ts`, 25 Dec 2026, from the EDM manual of the user). The show is made of designed looks, not of random patterns:
  `makeTeams` splits the rig in four teams (narrow beams, the other heads, washes, LED bars; equal heads are split by row, height or inside/outside);
  a `Look` gives every team a job (light, movement, beats per turn, colour 0 / 1 / white), two or three teams speak and only an impact uses all of them;
  `BOOK` has the sequences of each part: a drop goes impact (bars 0-1), answer, development, second wind and end; a build-up climbs three steps and never goes back;
  `Director.tell` avoids the last sequences, so two drops in a row differ; a scene keeps its sequence (`Scene.story`), also when it is saved.
  In small rigs (`compact` > 0.4), loose shows (sync < 0.3) and with inhuman > 0.9 the book is closed and the older patterns play. The phrases on the accents (`riff`) are the spice between looks.
  Guarded by `tests/auto/cues.test.ts`.
- Speed of the beams (`Renderer.aim`). A lit beam never runs, not even in the explosion of a drop. The whole rig has one cruising speed (`pace`, at most about
  92 degrees/s measured in the air, not per motor) that changes slowly; each head stays under 1.7 times the speed of its own figure lately (`own`) and starts, brakes and turns softly.
  When its place jumps or it stays far behind, it closes, travels in the dark at full speed and opens when it is there; while an impact lasts nobody closes.
  A head that is dark between two hits is not allowed to run unless it is closed: it would be lit again half way. The looks of one part have similar speeds.
  AUTO never takes "inhuman" over 0.9 (`CLEAR`): above it the book is closed. Guarded by `tests/auto/pace.test.ts`.
- Relay between pictures (`relayed`, `cover`, `early` in the renderer). When the look, the scene or the way of playing changes, every head that has to go more than 10 degrees away
  closes at once, travels in the dark and comes back in place on a beat; washes (pulse) and LED bars (run) hold the rhythm meanwhile. A chapter known in advance starts one beat earlier,
  so that the heads open in place on the "1". In the first three beats of a drop nobody hides: the whole rig strikes, then it changes. Rigs with heads only go in two halves.
  No cover in blackouts, claps or few-light moments: that dark is wanted. Guarded by `tests/auto/relay.test.ts`.
- By rule something changes in every bar (`take` in the renderer): the pattern of light turns into a relative (`lightIn`), it runs the other way and the teams exchange colours; a long groove
  also changes its figures every four bars (`turned`). Calm music only passes the colours softly. A locked scene does not. Guarded by `tests/auto/bars.test.ts`.
- `abrir.bat` rebuilds by itself when the code is newer than the program: on 25 Dec 2026 the user was judging a build of the day before.
- Contrast, after a light design that the user calls epic (25 Dec 2026). Colour tells the song: two colours (`duo`) and another one for its calm parts (`hush`, `CALM_SIDE`), which a build-up keeps
  until the drop brings the first ones back; the program takes another palette only when a new song begins or after 150 s. Black before a drop lasts one beat, two if the drums have left, four if the music
  has too (`hush4`). The `forge` look tells a hit in layers. The impacts open the beams, which jump in width only in the dark (`wide`). Black over loud music is limited (`loudBlack`). `tests/auto/epic.test.ts`.
- Kind of music (`AutoShow.follow`, only with AUTO): the controls move 85 % of the way to the type that sounds. Songs go to a point between lounge and concert given by
  `lively`, an absolute measure (rhythm, energy, aggression) unlike the scene fader, which is relative to the song. At 80 to 91 BPM (half of drum & bass, or hip hop) the chosen type stays.
- Exam with 73 songs the networks never heard (34 club, 39 not; thresholds were adjusted looking at them, so slightly optimistic), old engine -> new: right bar line 8 beats before 7 % -> 25 %,
  2 beats before 17 % -> 31 %; hits within 0.1 s 4 % -> 26 %, hits found 86 % both; false announcements per hour in songs 37 -> 6, false hits 7.6 -> 3.6; in club music 7.3 -> 7.7 (no better).
- Lasers (opt-in, `roles.lasers`): level in `renderer.laser`, figure / size / rotation in `renderer.lasers`. `rig.laserRoom` limits the opening so that
  every ray stays 3 m over the audience in the model, and keeps a laser off when it cannot.
- `downbeat.ts`: which of the 8 half beats of the bar is the "1" (small network over clues, `barWeights.ts`, trained by `scripts/autoshow/train_bar.py`). `memory.ts`: 32 bit print per
  half beat, compared along diagonals with everything heard before; gives the place in a known song and its next drop / break / hole, which
  `Director.foresee` executes on the beat. Stored in IndexedDB by `engine/songStore.ts` (per computer, not in the show file).
- `Director.quiet`: calm music overrides rate, attack, head speed and flicker whatever the controls say.
- `riff.ts`: phrases. `Accents` learns what the song hits in 32 slots (two bars); `compose` sketches 60 sentences (swell, ping, hit, stutter, rest)
  and keeps the one that fits them best. It replaces the patterns while it plays. Reference: a hand-made show given by the user.
- `roll.ts`: rate of the noise pulses (1/2/4/8 per beat); a roll that doubles is a build-up. `Director.expect` votes for the bar line of the drop
  (network, roll, phrase, silence); `hold` freezes and gathers just before it, `rage` opens everything for the first bars.
- `few` (a couple of travelling beams) and `clap` (one group in one colour on claps that sound alone) also replace the patterns for a while.
- One idea at a time (`CLEAR` in `scene.ts`, up to 90 % inhumanity): `Renderer.cast` hands out lead / answer / bed / off among heads, wash and pixels. Beams that blink stand still and take a new place at the start of a phrase; the lead has one colour and the rest another. Ideas last at least eight bars. The first bars of a drop are the exception.
- `figure.ts`: who is on in each step (14 rules: odd / even, walk, bounce, fill, open, gap, meet...). Riffs and stepped scenes keep their rhythm while the figure changes: three sentences with one, the fourth with another, a new pair every 32 beats. A second family fills the places that the leader leaves.
- `ensemble.ts`: small rigs (compact 0..1, full from 7 lights down). Each light takes the next picture only while it is off, light turns are free even when positions are mirrored, families answer instead of waiting, LED bars split in pieces, prism and zoom on the big hits.
- `support.ts`: what fixed washes (PARs) play while others lead, or when their scene would freeze: 17 plays, a new one every four bars, each with silence for every light, some told in the two colours of the song (`playTint`). In the looks of the book the washes also play them, except in the impacts and `forge`; accents (`slam`, `cover`) take half of the row at a time, and no fixed base light hides the figure. Under about 45 % ambient the room light goes round the PARs instead of standing still.
- `flash.ts`: strobes with every light, not only with strobe lamps: at the end of the sentences, in the climb and in the drop. The flash passes between groups (`turns`), so it looks fast while each light and the room stay under `flashLimit`. Up to 13 lights all of them take part; bigger rigs burn one family and dim the rest. From 32 lights up, `zoneOf` plays half of the heads and bars at a time in two of every four bars.
- Pulse: once firm, the grid of `analyzer.ts` changes tempo or phase only for the drums (`drums`); a melody in a break counts a quarter.
- Slow crossfade (`Director.melt`, `Renderer.meltPlan`): every light has a turn on a wheel; more groups the darker the show.
- `pilot.ts` (AUTO): controls = values of the user + pull of slow averages of the music. What is at 0 or in `mine` is not touched.
- White while held: in the `Engine`, after everything and before grand master / blackout; lasers and strobes go dark.
- Pause: `still.ts` runs after the renderer; it holds a picture made of the recent mean levels, and slows the renderer's `dt` to 0 so that heads brake and go on.
- Scene lock: `Director.view` is a frozen copy (prototype = the director) that the renderer reads instead; the director keeps listening underneath.
- Scene fader (`params.heat`, null = automatic): `Director.warm` turns energy and strong beats per second into 0..1. `section` is what is heard, `play` is what the
  lights do: a "groove" or "build" with few strong beats plays calm scenes, a full rhythm called "break" plays a groove. By hand it rules in both directions.
- `suggest.ts`: advice. Saved in `show.autoshow` (controls, scenes, taste), outside undo.

### Aim calibration (src/viz/calibrate.ts, src/app/calibration.ts, CalibPanel)
- Measured pan/tilt at known points -> least squares for position + rotation, with a prior on the drawn pose (one point is enough to improve).
- The solved pose is written to `fixture.transform`, so every aiming path uses it. `fixture.calib` keeps the drawn pose and the points; it is
  ignored once the fixture is moved by hand. Pan/tilt values already stored in presets and cues are not rewritten.

### Rust (src-tauri)
- DMX output thread at fixed rate (default 40 Hz) sending the latest universes to each configured output:
  Enttec USB Pro (serial, label 6), Open DMX FTDI (serial break + 250 kbaud 8N2), Art-Net (ArtDmx UDP 6454), sACN (E1.31).
- Commands: `dmx_frame` (raw body: u16 LE count + [u16 universe + 512 bytes]*count), `dmx_configure`, `dmx_status`,
  `list_serial_ports`, `save_text_file`, `read_text_file`, plus dialog plugin.
- JS bridge `src/platform/index.ts` with browser fallbacks (download/upload, no DMX) so the app runs in a browser for dev/tests.

### Neveal Debug (debug/, src/debug)
Separate program, never part of the release: everything in `src/debug` is loaded only with `VITE_NEVEAL_DEBUG`.
- `src/debug/link.ts` sends to `ws://127.0.0.1:4777/app`: JPEG frames (5/s, `onFrame` of the Visualizer, encoded in `jpeg.worker.ts`), PCM (22 kHz,
  `tap.ts` wraps `AutoShow.feed` in the engine worker → BroadcastChannel), state 4/s, lights 2/s, section / scene / error events. Binary = kind u8 + time f64 + data.
- Hot updates are held (`vite.config.ts`): the server decides when the change is finished and the types pass. If only the engine changed (`ENGINE` in
  `server.mjs`: src/auto except types.ts, and the worker files of src/engine), `swap.ts` starts a second worker with the new code, gives it the last 40 s
  of music faster than real time (`tap.ts`: tee + warm), and puts it in `engineSlot`; if it fails, the old one goes on. Anything else reloads the page,
  keeping the show, the workspace, the audio source and the running autoshow in sessionStorage.
- `stages.ts`: stages for testing made with the planner (`propose` + `applyToShow`), same number = same stage, without DMX outputs. The show of the user is
  kept in `link.ts` and in the autosave (`autosave.hold`) while one of them is in place.
- `debug/loop.mjs`: the improvement loop. The program picks the stage, measures (`bench.mjs`: Autoshow in Node on six stages, fixed seeds), runs the tests,
  undoes and writes LOOP.md; Claude closes each round with `fin_vuelta`. In the loop only src/auto can be written, without the music generator nor the limits.
- `debug/server.mjs`: only 127.0.0.1, checks Host and Origin; starts `tauri dev` with its own WebView2 folder so that it can live next to the installed app.
  `brain.mjs`: Claude Agent SDK with Read/Grep/Glob/Edit/Write and the tools mirar, esperar, estado, comprobar, aplicar, pista, escenario, medir, fin_vuelta. Every write passes through
  `Changes.allowed` (PreToolUse hook), which also keeps the previous bytes for undo. `ui/moment.js` draws the pictures that Claude receives.
- Tests: `cd debug && npm test`.

## Cross-module APIs (contracts)

- **Profiles** (engine module): `src/core/profile/ofl.ts` exports `parseOfl(id: string, raw: unknown): FixtureProfile`.
  `src/core/profile/builtin.ts` exports `BUILTIN_PROFILES: Record<string, unknown>` (raw OFL-format JSON by id) with
  at least these ids: `neveal:beam-7r`, `neveal:spot`, `neveal:wash-zoom`, `neveal:par-rgbw`, `neveal:par-rgbwauv`,
  `neveal:pixel-bar-12`, `neveal:matrix-5x5`, `neveal:strobe`, `neveal:blinder-2`, `neveal:laser-rgb`, `neveal:smoke`,
  `neveal:hazer`, `neveal:led-screen`, `neveal:flower`, `neveal:dimmer`, `neveal:scanner`.
  `src/core/profile/library.ts` exports `loadLibraryIndex(): Promise<LibraryEntry[]>` (fetches `/library/index.json`),
  `loadRawProfile(id: string): Promise<unknown>` (builtin or fetched OFL json), and
  `profilesFromShow(raw: Record<string, unknown>): Map<string, FixtureProfile>` (cached parse).
- **Engine**: `src/engine/Engine.ts` exports class `Engine` (pure, no worker APIs; `handle(msg: ToEngine)`,
  `tick(nowSeconds)`), `src/engine/worker.ts` is the worker entry. `src/engine/templates.ts` exports
  `EFFECT_TEMPLATES: { id: string; nameKey: string; family: AttrFamily; make(fixtureIds: string[]): EffectInstance }[]`.
- **Engine access from UI**: `src/app/engineBridge.ts` (`sendToEngine`, `onEngineFrame`, `useLive`, `getLayout`).
  The engine client `src/app/engineClient.ts` (UI shell) owns the worker and feeds the bridge, the viz and DMX output.
- **Visualizer access**: `src/app/vizBridge.ts` (`getViz`, `onVizReady`, `onVizEvent`).
  Implementation entry: `src/viz/Visualizer.ts` exports `createVisualizer: CreateVisualizer`.
- **Programmer** (UI program module): `src/app/programmer.ts` zustand store mirroring programmer values
  (fixtureId -> element -> attr -> value) + actions (`setAttr(attr, value | perFixtureFn)`, `clear()`, `applyPreset`...),
  sending deltas with `sendToEngine`.
- **Media**: `src/media/api.ts` (`createMediaEngine` exported by `src/media/MediaEngine.ts`);
  `src/media/ui/MediaWorkspace.ts(x)` exports `MediaWorkspace: WorkspaceDef`;
  `src/media/ui/OutputWindow.tsx` default-exports the component rendered when `location.hash` starts with `#/output/`.
- **Workspaces**: `src/ui/workspace.ts` `WorkspaceDef`. Program module exports `ProgramWorkspace` and `ShowWorkspace`
  from `src/ui/program/index.ts`. Shell module owns `BuildWorkspace`, `PatchWorkspace`, `SettingsWorkspace`.
- **Platform**: `src/platform/index.ts` exports `platform` with: `isDesktop`, `sendDmx(universes: number[], data: Uint8Array)`,
  `configureDmx(outputs: DmxOutput[], rateHz: number)`, `dmxStatus()`, `listSerialPorts()`, `saveShowDialog(json, suggestedName, currentPath?)`
  -> path|null, `openShowDialog()` -> {path, json}|null, `pickMediaFile()` -> {path, url}|null, `listMonitors()`,
  `openOutputWindow(opts)`, `closeOutputWindow(label)`.
- Styles: `src/styles/tokens.css` CSS variables; each module ships its own CSS file imported by its components,
  with class names prefixed by module (`nv-build-…`, `nv-prog-…`, `nv-media-…`).

## Directory ownership (parallel development)

| Area | Files |
|---|---|
| Engine & codec & library | `src/core/profile/ofl.ts`, `builtin.ts`, `library.ts`, `src/core/codec/**`, `src/core/color.ts`, `src/engine/**` (except protocol.ts), `scripts/build-library.mjs`, `public/library/**`, `tests/engine/**` |
| Visualizer | `src/viz/**` (implements `src/viz/api.ts`), `viz-demo.html`, `tests/viz/**` |
| Rust / platform | `src-tauri/**`, `src/platform/**` |
| UI shell | `src/main.tsx`, `src/App.tsx`, `src/ui/shell/**`, `src/ui/common/**`, `src/ui/build/**`, `src/ui/patch/**`, `src/ui/settings/**`, `src/app/engineClient.ts`, `src/app/*` except programmer/cues files, `src/styles/app.css`, `src/i18n/shell.ts` |
| UI program/show | `src/ui/program/**`, `src/ui/show/**`, `src/app/programmer.ts`, `src/app/cues.ts`, `src/app/selection.ts`, `src/i18n/program.ts` |
| Media / screens | `src/media/**` (incl. `src/media/ui/**`), `src/i18n/media.ts` |

Shared contract files (attributes, profile/types, layout, show/types, engine/protocol, viz/api, app/store,
app/engineBridge, app/vizBridge, media/api, ui/workspace, i18n/index, styles/tokens.css, DESIGN.md) are owned by the
lead; propose changes in your final report instead of changing them (tiny additive fixes are OK if unavoidable —
report them).
