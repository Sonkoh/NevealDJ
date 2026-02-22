use rodio::{Decoder, OutputStream, Sink};
use std::collections::HashMap;
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::thread;
use std::time::{Duration, Instant};

enum AudioCommand {
    Load {
        deck: u8,
        path: PathBuf,
        reply: Sender<Result<(), String>>,
    },
    Play {
        deck: u8,
        reply: Sender<Result<(), String>>,
    },
    Pause {
        deck: u8,
        reply: Sender<Result<(), String>>,
    },
    Unload {
        deck: u8,
        reply: Sender<Result<(), String>>,
    },
    SetSpeed {
        deck: u8,
        speed: f32,
        reply: Sender<Result<(), String>>,
    },
    Seek {
        deck: u8,
        position_secs: f64,
        reply: Sender<Result<(), String>>,
    },
    CuePress {
        deck: u8,
        cue_secs: f64,
        preview: bool,
        reply: Sender<Result<(), String>>,
    },
    CueRelease {
        deck: u8,
        cue_secs: f64,
        reply: Sender<Result<(), String>>,
    },
    SetLoop {
        deck: u8,
        loop_in_secs: Option<f64>,
        loop_out_secs: Option<f64>,
        active: bool,
        reply: Sender<Result<(), String>>,
    },
    Playback {
        deck: u8,
        reply: Sender<Result<f64, String>>,
    },
    IsLoaded {
        deck: u8,
        reply: Sender<bool>,
    },
    IsFinished {
        deck: u8,
        reply: Sender<bool>,
    },
    Shutdown,
}

struct DeckPlayer {
    sink: Sink,
    playback_offset_secs: f64,
    started_at: Option<Instant>,
    speed: f64,
    frozen_by_zero_speed: bool,
    loop_in_secs: Option<f64>,
    loop_out_secs: Option<f64>,
    loop_active: bool,
}

pub struct AudioEngine {
    sender: Sender<AudioCommand>,
}

impl AudioEngine {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || worker_loop(rx));
        Self { sender: tx }
    }

    pub fn load_deck(&self, deck: u8, path: &Path) -> Result<(), String> {
        self.request(|reply| AudioCommand::Load {
            deck,
            path: path.to_path_buf(),
            reply,
        })
    }

    pub fn play_deck(&self, deck: u8) -> Result<(), String> {
        self.request(|reply| AudioCommand::Play { deck, reply })
    }

    pub fn pause_deck(&self, deck: u8) -> Result<(), String> {
        self.request(|reply| AudioCommand::Pause { deck, reply })
    }

    pub fn unload_deck(&self, deck: u8) -> Result<(), String> {
        self.request(|reply| AudioCommand::Unload { deck, reply })
    }

    pub fn set_speed_deck(&self, deck: u8, speed: f32) -> Result<(), String> {
        self.request(|reply| AudioCommand::SetSpeed { deck, speed, reply })
    }

    pub fn seek_deck(&self, deck: u8, position_secs: f64) -> Result<(), String> {
        self.request(|reply| AudioCommand::Seek {
            deck,
            position_secs,
            reply,
        })
    }

    pub fn playback_deck(&self, deck: u8) -> Result<f64, String> {
        let (reply_tx, reply_rx) = mpsc::channel();
        self.sender
            .send(AudioCommand::Playback {
                deck,
                reply: reply_tx,
            })
            .map_err(|_| "No se pudo enviar comando al audio engine".to_string())?;
        reply_rx
            .recv()
            .map_err(|_| "No se pudo recibir respuesta del audio engine".to_string())?
    }

    pub fn cue_press_deck(&self, deck: u8, cue_secs: f64, preview: bool) -> Result<(), String> {
        self.request(|reply| AudioCommand::CuePress {
            deck,
            cue_secs,
            preview,
            reply,
        })
    }

    pub fn cue_release_deck(&self, deck: u8, cue_secs: f64) -> Result<(), String> {
        self.request(|reply| AudioCommand::CueRelease {
            deck,
            cue_secs,
            reply,
        })
    }

    pub fn set_loop_deck(
        &self,
        deck: u8,
        loop_in_secs: Option<f64>,
        loop_out_secs: Option<f64>,
        active: bool,
    ) -> Result<(), String> {
        self.request(|reply| AudioCommand::SetLoop {
            deck,
            loop_in_secs,
            loop_out_secs,
            active,
            reply,
        })
    }

    pub fn is_loaded(&self, deck: u8) -> Result<bool, String> {
        let (reply_tx, reply_rx) = mpsc::channel();
        self.sender
            .send(AudioCommand::IsLoaded {
                deck,
                reply: reply_tx,
            })
            .map_err(|_| "No se pudo enviar comando al audio engine".to_string())?;
        reply_rx
            .recv()
            .map_err(|_| "No se pudo recibir respuesta del audio engine".to_string())
    }

    pub fn is_finished(&self, deck: u8) -> Result<bool, String> {
        let (reply_tx, reply_rx) = mpsc::channel();
        self.sender
            .send(AudioCommand::IsFinished {
                deck,
                reply: reply_tx,
            })
            .map_err(|_| "No se pudo enviar comando al audio engine".to_string())?;
        reply_rx
            .recv()
            .map_err(|_| "No se pudo recibir respuesta del audio engine".to_string())
    }

    fn request<F>(&self, builder: F) -> Result<(), String>
    where
        F: FnOnce(Sender<Result<(), String>>) -> AudioCommand,
    {
        let (reply_tx, reply_rx) = mpsc::channel();
        self.sender
            .send(builder(reply_tx))
            .map_err(|_| "No se pudo enviar comando al audio engine".to_string())?;
        reply_rx
            .recv()
            .map_err(|_| "No se pudo recibir respuesta del audio engine".to_string())?
    }
}

impl Drop for AudioEngine {
    fn drop(&mut self) {
        let _ = self.sender.send(AudioCommand::Shutdown);
    }
}

fn worker_loop(rx: Receiver<AudioCommand>) {
    let stream_bundle = OutputStream::try_default()
        .map_err(|err| format!("No se pudo abrir el dispositivo de audio: {err}"));
    let mut players: HashMap<u8, DeckPlayer> = HashMap::new();
    const LOOP_TICK_MS: u64 = 4;

    loop {
        match rx.recv_timeout(Duration::from_millis(LOOP_TICK_MS)) {
            Ok(command) => match command {
                AudioCommand::Load { deck, path, reply } => {
                    let result = load_sink_for_deck(&stream_bundle, &mut players, deck, &path);
                    let _ = reply.send(result);
                }
                AudioCommand::Play { deck, reply } => {
                    let result = play_deck(&mut players, deck);
                    let _ = reply.send(result);
                }
                AudioCommand::Pause { deck, reply } => {
                    let result = pause_deck(&mut players, deck);
                    let _ = reply.send(result);
                }
                AudioCommand::Unload { deck, reply } => {
                    let result = unload_deck(&mut players, deck);
                    let _ = reply.send(result);
                }
                AudioCommand::SetSpeed { deck, speed, reply } => {
                    let result = set_speed_deck(&mut players, deck, speed);
                    let _ = reply.send(result);
                }
                AudioCommand::Seek {
                    deck,
                    position_secs,
                    reply,
                } => {
                    let result = seek_deck(&mut players, deck, position_secs);
                    let _ = reply.send(result);
                }
                AudioCommand::CuePress {
                    deck,
                    cue_secs,
                    preview,
                    reply,
                } => {
                    let result = cue_press_deck(&mut players, deck, cue_secs, preview);
                    let _ = reply.send(result);
                }
                AudioCommand::CueRelease {
                    deck,
                    cue_secs,
                    reply,
                } => {
                    let result = cue_release_deck(&mut players, deck, cue_secs);
                    let _ = reply.send(result);
                }
                AudioCommand::SetLoop {
                    deck,
                    loop_in_secs,
                    loop_out_secs,
                    active,
                    reply,
                } => {
                    let result =
                        set_loop_deck(&mut players, deck, loop_in_secs, loop_out_secs, active);
                    let _ = reply.send(result);
                }
                AudioCommand::Playback { deck, reply } => {
                    let result = playback_deck(&mut players, deck);
                    let _ = reply.send(result);
                }
                AudioCommand::IsLoaded { deck, reply } => {
                    let _ = reply.send(players.contains_key(&deck));
                }
                AudioCommand::IsFinished { deck, reply } => {
                    let finished = players
                        .get(&deck)
                        .map(|player| player.sink.empty())
                        .unwrap_or(false);
                    let _ = reply.send(finished);
                }
                AudioCommand::Shutdown => {
                    break;
                }
            },
            Err(RecvTimeoutError::Timeout) => {
                tick_loops(&mut players);
                continue;
            }
            Err(RecvTimeoutError::Disconnected) => {
                break;
            }
        }

        tick_loops(&mut players);
    }
}

fn load_sink_for_deck(
    stream_bundle: &Result<(OutputStream, rodio::OutputStreamHandle), String>,
    players: &mut HashMap<u8, DeckPlayer>,
    deck: u8,
    path: &Path,
) -> Result<(), String> {
    let (_, stream_handle) = stream_bundle.as_ref().map_err(|err| err.to_string())?;

    let file = File::open(path).map_err(|err| {
        format!(
            "No se pudo abrir el archivo de audio '{}': {}",
            path.display(),
            err
        )
    })?;
    let reader = BufReader::new(file);
    let source = Decoder::new(reader)
        .map_err(|err| format!("No se pudo decodificar '{}': {}", path.display(), err))?;
    let sink = Sink::try_new(stream_handle).map_err(|err| {
        format!(
            "No se pudo crear el reproductor para deck {}: {}",
            deck, err
        )
    })?;
    sink.pause();
    sink.append(source);

    if let Some(previous) = players.insert(
        deck,
        DeckPlayer {
            sink,
            playback_offset_secs: 0.0,
            started_at: None,
            speed: 1.0,
            frozen_by_zero_speed: false,
            loop_in_secs: None,
            loop_out_secs: None,
            loop_active: false,
        },
    ) {
        previous.sink.stop();
    }

    Ok(())
}

fn play_deck(players: &mut HashMap<u8, DeckPlayer>, deck: u8) -> Result<(), String> {
    let player = players
        .get(&deck)
        .ok_or_else(|| format!("El deck {} no tiene un track cargado en audio engine", deck))?;

    if player.sink.empty() {
        return Err(format!(
            "El track cargado en deck {} ya termino; recargalo para reproducir de nuevo",
            deck
        ));
    }

    let player = players
        .get_mut(&deck)
        .ok_or_else(|| format!("El deck {} no tiene un track cargado en audio engine", deck))?;

    if player.speed <= 0.0 {
        player.started_at = None;
        player.frozen_by_zero_speed = true;
        player.sink.pause();
        return Ok(());
    }

    if player.started_at.is_none() {
        player.started_at = Some(Instant::now());
    }
    player.frozen_by_zero_speed = false;
    player.sink.play();
    Ok(())
}

fn pause_deck(players: &mut HashMap<u8, DeckPlayer>, deck: u8) -> Result<(), String> {
    let player = players
        .get_mut(&deck)
        .ok_or_else(|| format!("El deck {} no tiene un track cargado en audio engine", deck))?;
    sync_playback_offset(player);
    player.started_at = None;
    player.frozen_by_zero_speed = false;
    player.sink.pause();
    Ok(())
}

fn unload_deck(players: &mut HashMap<u8, DeckPlayer>, deck: u8) -> Result<(), String> {
    if let Some(player) = players.remove(&deck) {
        player.sink.stop();
    }
    Ok(())
}

fn set_speed_deck(
    players: &mut HashMap<u8, DeckPlayer>,
    deck: u8,
    speed: f32,
) -> Result<(), String> {
    if !speed.is_finite() || speed < 0.0 {
        return Err(format!("Speed invalido para deck {}: {}", deck, speed));
    }

    let player = players
        .get_mut(&deck)
        .ok_or_else(|| format!("El deck {} no tiene un track cargado en audio engine", deck))?;

    sync_playback_offset(player);
    let was_running = player.started_at.is_some();
    player.started_at = None;
    player.speed = speed as f64;

    if speed == 0.0 {
        if was_running {
            player.frozen_by_zero_speed = true;
        }
        player.sink.pause();
        return Ok(());
    }

    player.sink.set_speed(speed);
    if was_running || player.frozen_by_zero_speed {
        player.sink.play();
        player.started_at = Some(Instant::now());
    }
    player.frozen_by_zero_speed = false;
    Ok(())
}

fn seek_deck(
    players: &mut HashMap<u8, DeckPlayer>,
    deck: u8,
    position_secs: f64,
) -> Result<(), String> {
    if !position_secs.is_finite() || position_secs < 0.0 {
        return Err(format!(
            "Posicion invalida para deck {}: {}",
            deck, position_secs
        ));
    }

    let player = players
        .get_mut(&deck)
        .ok_or_else(|| format!("El deck {} no tiene un track cargado en audio engine", deck))?;

    let target = Duration::from_secs_f64(position_secs.max(0.0));
    player
        .sink
        .try_seek(target)
        .map_err(|err| format!("No se pudo hacer seek en deck {}: {}", deck, err))?;

    let was_running = player.started_at.is_some();
    player.playback_offset_secs = target.as_secs_f64();
    player.started_at = if was_running && player.speed > 0.0 {
        Some(Instant::now())
    } else {
        None
    };
    Ok(())
}

fn cue_press_deck(
    players: &mut HashMap<u8, DeckPlayer>,
    deck: u8,
    cue_secs: f64,
    preview: bool,
) -> Result<(), String> {
    seek_deck(players, deck, cue_secs)?;
    if preview {
        play_deck(players, deck)
    } else {
        pause_deck(players, deck)
    }
}

fn cue_release_deck(
    players: &mut HashMap<u8, DeckPlayer>,
    deck: u8,
    cue_secs: f64,
) -> Result<(), String> {
    pause_deck(players, deck)?;
    seek_deck(players, deck, cue_secs)
}

fn set_loop_deck(
    players: &mut HashMap<u8, DeckPlayer>,
    deck: u8,
    loop_in_secs: Option<f64>,
    loop_out_secs: Option<f64>,
    active: bool,
) -> Result<(), String> {
    let player = players
        .get_mut(&deck)
        .ok_or_else(|| format!("El deck {} no tiene un track cargado en audio engine", deck))?;

    player.loop_in_secs = loop_in_secs.map(|value| value.max(0.0));
    player.loop_out_secs = loop_out_secs.map(|value| value.max(0.0));
    player.loop_active = active;

    if player.loop_active {
        let _ = enforce_loop_for_player(player);
    }

    Ok(())
}

fn playback_deck(players: &mut HashMap<u8, DeckPlayer>, deck: u8) -> Result<f64, String> {
    let player = players
        .get_mut(&deck)
        .ok_or_else(|| format!("El deck {} no tiene un track cargado en audio engine", deck))?;

    enforce_loop_for_player(player)?;

    if player.sink.empty() {
        let ended_pos = player.sink.get_pos().as_secs_f64();
        if ended_pos.is_finite() && ended_pos >= 0.0 {
            player.playback_offset_secs = ended_pos;
        }
        player.started_at = None;
        player.frozen_by_zero_speed = false;
        return Ok(player.playback_offset_secs);
    }

    let dynamic = player
        .started_at
        .map(|started_at| started_at.elapsed().as_secs_f64() * player.speed)
        .unwrap_or(0.0);
    Ok(player.playback_offset_secs + dynamic)
}

fn sync_playback_offset(player: &mut DeckPlayer) {
    if let Some(started_at) = player.started_at {
        player.playback_offset_secs += started_at.elapsed().as_secs_f64() * player.speed;
    }
}

fn tick_loops(players: &mut HashMap<u8, DeckPlayer>) {
    for player in players.values_mut() {
        let _ = enforce_loop_for_player(player);
    }
}

fn enforce_loop_for_player(player: &mut DeckPlayer) -> Result<(), String> {
    if !player.loop_active || player.speed <= 0.0 {
        return Ok(());
    }

    let (loop_in, loop_out) = match (player.loop_in_secs, player.loop_out_secs) {
        (Some(loop_in), Some(loop_out)) if loop_out > loop_in + 1e-6 => (loop_in, loop_out),
        _ => return Ok(()),
    };

    let Some(started_at) = player.started_at else {
        return Ok(());
    };

    if player.sink.empty() {
        let target = loop_in.max(0.0);
        player
            .sink
            .try_seek(Duration::from_secs_f64(target))
            .map_err(|err| format!("No se pudo hacer loop seek en deck: {}", err))?;
        player.sink.play();
        player.playback_offset_secs = target;
        player.started_at = Some(Instant::now());
        return Ok(());
    }

    let current = player.playback_offset_secs + started_at.elapsed().as_secs_f64() * player.speed;
    if current < loop_out {
        return Ok(());
    }

    let span = (loop_out - loop_in).max(1e-6);
    let overshoot = (current - loop_out).max(0.0);
    let target = (loop_in + (overshoot % span)).max(0.0);
    player
        .sink
        .try_seek(Duration::from_secs_f64(target))
        .map_err(|err| format!("No se pudo hacer loop seek en deck: {}", err))?;
    player.sink.play();
    player.playback_offset_secs = target;
    player.started_at = Some(Instant::now());
    Ok(())
}
