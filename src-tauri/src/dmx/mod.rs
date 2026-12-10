//! DMX output engine.
//!
//! The frontend pushes the latest universes with `dmx_frame` (~40–60×/s). They are stored in a small
//! lock-protected map (critical sections are a few memcpy's). Every enabled output runs in its own
//! thread with a drift-free fixed-rate loop (default 40 Hz) that copies its universe from the latest
//! frame and sends it, refreshing even when nothing changed. One thread per output means a blocking
//! or disappearing device (USB unplugged, stuck driver) never delays the others; failed outputs
//! retry every 2 s.

pub mod protocol;
pub mod timing;
mod worker;

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use protocol::DMX_SLOTS;

pub type Universe = [u8; DMX_SLOTS];

pub const DEFAULT_RATE_HZ: u32 = 40;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum OutputKind {
    EnttecPro,
    OpenDmx,
    Artnet,
    Sacn,
    #[serde(other)]
    Unknown,
}

/// Mirrors TS `DmxOutput` (src/show/types.ts).
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DmxOutputConfig {
    pub id: String,
    pub kind: OutputKind,
    #[serde(default)]
    pub enabled: bool,
    /// show universe (1-based) sent by this output
    #[serde(default = "one")]
    pub universe: u32,
    #[serde(default)]
    pub port: Option<String>,
    #[serde(default)]
    pub host: Option<String>,
    #[serde(default)]
    pub remote_universe: Option<u32>,
}

fn one() -> u32 {
    1
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OutputStatus {
    pub id: String,
    pub ok: bool,
    pub message: String,
    pub fps: f32,
    pub frames_sent: u64,
}

/// Latest universes by show universe number (1-based), with the generation of the frame that wrote them.
#[derive(Default)]
struct FrameStore {
    generation: u64,
    universes: HashMap<u16, (u64, Box<Universe>)>,
}

/// State shared between the command handlers and the output threads.
pub struct Shared {
    frame: Mutex<FrameStore>,
    pub rate_hz: AtomicU32,
    /// incremented to make every output send immediately (blackout)
    pub kick: AtomicU64,
    /// while set, outputs send zeros whatever the frame says
    pub blackout_hold: AtomicBool,
    /// sACN component identifier, stable for the app run
    pub cid: [u8; 16],
}

impl Shared {
    /// Copies the latest data of `universe` into `out` (zeros when unknown or blacked out).
    pub fn read_universe(&self, universe: u16, out: &mut Universe) {
        if self.blackout_hold.load(Ordering::Relaxed) {
            out.fill(0);
            return;
        }
        let frame = self.frame.lock();
        match frame.universes.get(&universe) {
            Some((_, d)) => out.copy_from_slice(&d[..]),
            None => out.fill(0),
        }
    }
}

pub(crate) struct StatusCell {
    pub ok: bool,
    pub message: String,
    pub fps: f32,
    pub frames_sent: u64,
}

struct WorkerHandle {
    config: DmxOutputConfig,
    stop: Arc<AtomicBool>,
    status: Arc<Mutex<StatusCell>>,
    thread: Option<JoinHandle<()>>,
}

pub struct DmxEngine {
    shared: Arc<Shared>,
    workers: Mutex<Vec<WorkerHandle>>,
}

impl Default for DmxEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl DmxEngine {
    pub fn new() -> Self {
        DmxEngine {
            shared: Arc::new(Shared {
                frame: Mutex::new(FrameStore::default()),
                rate_hz: AtomicU32::new(DEFAULT_RATE_HZ),
                kick: AtomicU64::new(0),
                blackout_hold: AtomicBool::new(false),
                cid: make_cid(),
            }),
            workers: Mutex::new(Vec::new()),
        }
    }

    /// Applies a raw `dmx_frame` body. Universes absent from the frame are zeroed.
    pub fn apply_frame(&self, body: &[u8]) -> Result<usize, String> {
        // validate before touching the stored frame
        protocol::parse_frame_body(body, |_, _| {})?;
        let mut frame = self.shared.frame.lock();
        let gen = frame.generation.wrapping_add(1);
        frame.generation = gen;
        let count = protocol::parse_frame_body(body, |uni, data| {
            let slot = frame.universes.entry(uni).or_insert_with(|| (0, Box::new([0u8; DMX_SLOTS])));
            slot.0 = gen;
            slot.1.copy_from_slice(data);
        })?;
        if frame.universes.len() > count {
            for (g, d) in frame.universes.values_mut() {
                if *g != gen {
                    *g = gen;
                    d.fill(0);
                }
            }
        }
        Ok(count)
    }

    pub fn set_rate(&self, rate_hz: u32) {
        self.shared.rate_hz.store(timing::clamp_rate(rate_hz), Ordering::Relaxed);
    }

    /// Reconciles running output threads with `outputs`: unchanged outputs keep running (no glitch),
    /// changed/removed ones are stopped, new enabled ones are started.
    pub fn configure(&self, outputs: Vec<DmxOutputConfig>, rate_hz: u32) {
        self.set_rate(rate_hz);
        let mut workers = self.workers.lock();
        let mut old: Vec<WorkerHandle> = std::mem::take(&mut *workers);
        let mut stopped_threads: Vec<(Option<String>, JoinHandle<()>)> = Vec::new();

        let mut next: Vec<WorkerHandle> = Vec::with_capacity(outputs.len());
        for cfg in outputs {
            if next.iter().any(|w| w.config.id == cfg.id) {
                continue; // duplicate id
            }
            if let Some(pos) = old.iter().position(|w| w.config == cfg) {
                next.push(old.swap_remove(pos));
                continue;
            }
            next.push(WorkerHandle {
                config: cfg,
                stop: Arc::new(AtomicBool::new(false)),
                status: Arc::new(Mutex::new(StatusCell { ok: false, message: String::new(), fps: 0.0, frames_sent: 0 })),
                thread: None,
            });
        }
        // stop everything that is not reused
        for mut w in old {
            w.stop.store(true, Ordering::Relaxed);
            if let Some(t) = w.thread.take() {
                stopped_threads.push((serial_key(&w.config), t));
            }
        }
        // start new workers (a serial worker first waits for a stopping worker on the same port)
        for w in next.iter_mut() {
            if w.thread.is_some() {
                continue;
            }
            if !w.config.enabled {
                let mut s = w.status.lock();
                s.ok = false;
                s.message = "disabled".into();
                continue;
            }
            let key = serial_key(&w.config);
            let mut predecessors = Vec::new();
            if key.is_some() {
                let mut i = 0;
                while i < stopped_threads.len() {
                    if stopped_threads[i].0 == key {
                        predecessors.push(stopped_threads.swap_remove(i).1);
                    } else {
                        i += 1;
                    }
                }
            }
            w.thread = worker::spawn(
                w.config.clone(),
                self.shared.clone(),
                w.stop.clone(),
                w.status.clone(),
                predecessors,
            );
        }
        *workers = next;
        // remaining stopped threads end on their own (detached)
    }

    pub fn status(&self) -> Vec<OutputStatus> {
        self.workers
            .lock()
            .iter()
            .map(|w| {
                let s = w.status.lock();
                OutputStatus {
                    id: w.config.id.clone(),
                    ok: s.ok,
                    message: s.message.clone(),
                    fps: s.fps,
                    frames_sent: s.frames_sent,
                }
            })
            .collect()
    }

    /// Zeroes the stored frame and makes every output send immediately. With `hold`, outputs keep
    /// sending zeros (ignoring new frames) until called again with `hold = false`.
    pub fn blackout(&self, hold: Option<bool>) {
        match hold {
            Some(false) => {
                self.shared.blackout_hold.store(false, Ordering::Relaxed);
            }
            h => {
                if h == Some(true) {
                    self.shared.blackout_hold.store(true, Ordering::Relaxed);
                }
                for (_, d) in self.shared.frame.lock().universes.values_mut() {
                    d.fill(0);
                }
            }
        }
        self.shared.kick.fetch_add(1, Ordering::Relaxed);
    }

    /// Stops all output threads (waits up to `timeout` for them to exit). DMX devices hold their last
    /// frame; nothing is blacked out.
    pub fn shutdown(&self, timeout: Duration) {
        let mut workers = self.workers.lock();
        for w in workers.iter() {
            w.stop.store(true, Ordering::Relaxed);
        }
        let deadline = Instant::now() + timeout;
        for w in workers.iter_mut() {
            if let Some(t) = w.thread.take() {
                while !t.is_finished() && Instant::now() < deadline {
                    std::thread::sleep(Duration::from_millis(2));
                }
                if t.is_finished() {
                    let _ = t.join();
                }
            }
        }
        workers.clear();
    }

    #[cfg(test)]
    pub(crate) fn shared(&self) -> &Arc<Shared> {
        &self.shared
    }
}

fn serial_key(c: &DmxOutputConfig) -> Option<String> {
    match c.kind {
        OutputKind::EnttecPro | OutputKind::OpenDmx => c.port.as_ref().map(|p| p.trim().to_ascii_uppercase()),
        _ => None,
    }
}

/// Random-ish v4 UUID without extra dependencies (std's RandomState is seeded from the OS RNG).
fn make_cid() -> [u8; 16] {
    use std::hash::{BuildHasher, Hasher};
    let mut out = [0u8; 16];
    for (i, chunk) in out.chunks_mut(8).enumerate() {
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u64(i as u64);
        h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
        h.write_u32(std::process::id());
        chunk.copy_from_slice(&h.finish().to_le_bytes());
    }
    out[6] = (out[6] & 0x0F) | 0x40; // version 4
    out[8] = (out[8] & 0x3F) | 0x80; // RFC 4122 variant
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn body(unis: &[(u16, u8)]) -> Vec<u8> {
        let mut b = (unis.len() as u16).to_le_bytes().to_vec();
        for (u, v) in unis {
            b.extend_from_slice(&u.to_le_bytes());
            b.extend(std::iter::repeat_n(*v, 512));
        }
        b
    }

    #[test]
    fn config_deserializes_from_ts_shape() {
        let json = r#"[
          {"id":"a","kind":"enttec-pro","enabled":true,"universe":1,"port":"COM3"},
          {"id":"b","kind":"artnet","enabled":false,"universe":2,"host":"2.255.255.255","remoteUniverse":5},
          {"id":"c","kind":"sacn","enabled":true,"universe":3,"host":null},
          {"id":"d","kind":"open-dmx","enabled":true,"universe":1,"port":"COM4","extra":1},
          {"id":"e","kind":"something-new","enabled":true,"universe":1}
        ]"#;
        let v: Vec<DmxOutputConfig> = serde_json::from_str(json).unwrap();
        assert_eq!(v[0].kind, OutputKind::EnttecPro);
        assert_eq!(v[1].kind, OutputKind::Artnet);
        assert_eq!(v[1].remote_universe, Some(5));
        assert_eq!(v[2].kind, OutputKind::Sacn);
        assert_eq!(v[2].host, None);
        assert_eq!(v[3].kind, OutputKind::OpenDmx);
        assert_eq!(v[4].kind, OutputKind::Unknown);
        let s = serde_json::to_value(OutputStatus { id: "a".into(), ok: true, message: "".into(), fps: 40.0, frames_sent: 3 }).unwrap();
        assert_eq!(s["framesSent"], 3);
    }

    #[test]
    fn frames_replace_previous_and_blackout() {
        let e = DmxEngine::new();
        let mut u = [0u8; 512];
        assert_eq!(e.apply_frame(&body(&[(1, 10), (2, 20)])).unwrap(), 2);
        e.shared().read_universe(2, &mut u);
        assert_eq!(u[0], 20);
        // universe 2 no longer sent => zeroed
        e.apply_frame(&body(&[(1, 11)])).unwrap();
        e.shared().read_universe(2, &mut u);
        assert_eq!(u[0], 0);
        e.shared().read_universe(1, &mut u);
        assert_eq!(u[511], 11);
        // unknown universe reads as zeros
        e.shared().read_universe(9, &mut u);
        assert!(u.iter().all(|&b| b == 0));
        // malformed body keeps the previous frame
        assert!(e.apply_frame(&[1, 0, 1]).is_err());
        e.shared().read_universe(1, &mut u);
        assert_eq!(u[0], 11);
        // momentary blackout
        e.blackout(None);
        e.shared().read_universe(1, &mut u);
        assert_eq!(u[0], 0);
        // held blackout ignores new frames until released
        e.blackout(Some(true));
        e.apply_frame(&body(&[(1, 50)])).unwrap();
        e.shared().read_universe(1, &mut u);
        assert_eq!(u[0], 0);
        e.blackout(Some(false));
        e.shared().read_universe(1, &mut u);
        assert_eq!(u[0], 50);
    }

    #[test]
    fn artnet_output_sends_frames() {
        use std::net::UdpSocket;
        let rx = UdpSocket::bind("127.0.0.1:0").unwrap();
        rx.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let port = rx.local_addr().unwrap().port();
        let e = DmxEngine::new();
        e.apply_frame(&body(&[(3, 0x42)])).unwrap();
        e.configure(
            vec![DmxOutputConfig {
                id: "x".into(),
                kind: OutputKind::Artnet,
                enabled: true,
                universe: 3,
                port: None,
                host: Some(format!("127.0.0.1:{port}")),
                remote_universe: None,
            }],
            44,
        );
        let mut buf = [0u8; 1024];
        let (n, _) = rx.recv_from(&mut buf).unwrap();
        assert_eq!(n, protocol::ARTDMX_LEN);
        assert_eq!(&buf[..8], b"Art-Net\0");
        assert_eq!(buf[14], 2); // port address = universe - 1
        assert_eq!(buf[18], 0x42);
        // keeps refreshing without new frames
        let (n2, _) = rx.recv_from(&mut buf).unwrap();
        assert_eq!(n2, protocol::ARTDMX_LEN);
        std::thread::sleep(Duration::from_millis(100));
        let st = e.status();
        assert_eq!(st.len(), 1);
        assert!(st[0].ok, "{:?}", st[0]);
        assert!(st[0].frames_sent >= 2);
        e.shutdown(Duration::from_secs(1));
        assert!(e.status().is_empty());
    }

    #[test]
    fn output_rate_is_accurate() {
        use std::net::UdpSocket;
        let rx = UdpSocket::bind("127.0.0.1:0").unwrap();
        rx.set_read_timeout(Some(Duration::from_secs(1))).unwrap();
        let port = rx.local_addr().unwrap().port();
        let e = DmxEngine::new();
        let cfg = DmxOutputConfig {
            id: "rate".into(),
            kind: OutputKind::Sacn,
            enabled: true,
            universe: 1,
            port: None,
            host: Some(format!("127.0.0.1:{port}")),
            remote_universe: None,
        };
        e.configure(vec![cfg.clone()], 40);
        let mut buf = [0u8; 1024];
        rx.recv_from(&mut buf).unwrap(); // first packet
        let start = Instant::now();
        let mut n = 0;
        while start.elapsed() < Duration::from_millis(1000) {
            if rx.recv_from(&mut buf).is_ok() {
                n += 1;
            }
        }
        assert!((37..=42).contains(&n), "40 Hz output sent {n} packets in 1 s");
        // reconfiguring with an identical config keeps the same worker (frames counter continues)
        let before = e.status()[0].frames_sent;
        e.configure(vec![cfg], 40);
        assert!(e.status()[0].frames_sent >= before);
        e.shutdown(Duration::from_secs(1));
    }

    #[test]
    fn missing_serial_port_reports_error() {
        let e = DmxEngine::new();
        e.configure(
            vec![
                DmxOutputConfig {
                    id: "s".into(),
                    kind: OutputKind::EnttecPro,
                    enabled: true,
                    universe: 1,
                    port: Some("COM_DOES_NOT_EXIST_99".into()),
                    host: None,
                    remote_universe: None,
                },
                DmxOutputConfig {
                    id: "off".into(),
                    kind: OutputKind::Sacn,
                    enabled: false,
                    universe: 1,
                    port: None,
                    host: None,
                    remote_universe: None,
                },
            ],
            40,
        );
        std::thread::sleep(Duration::from_millis(300));
        let st = e.status();
        assert!(!st[0].ok);
        assert!(!st[0].message.is_empty());
        assert_eq!(st[1].message, "disabled");
        e.shutdown(Duration::from_secs(1));
    }
}
