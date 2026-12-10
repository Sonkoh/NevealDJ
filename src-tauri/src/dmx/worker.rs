//! One thread per enabled output: connect (retry every 2 s), then send at the configured rate.

use super::protocol::{self, DMX_SLOTS};
use super::timing::{spin_for, spin_until, Ticker};
use super::{DmxOutputConfig, OutputKind, Shared, StatusCell, Universe};
use parking_lot::Mutex;
use std::io::Write;
use std::net::{SocketAddr, ToSocketAddrs, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

const RECONNECT_DELAY: Duration = Duration::from_secs(2);
/// Max OS sleep slice while waiting for the next frame, so stop / blackout requests are seen quickly.
const WAIT_SLICE: Duration = Duration::from_millis(4);

/// A connected (or connectable) DMX destination.
trait Transport: Send {
    /// Opens the device / socket. Returns a human readable description for the status.
    fn open(&mut self) -> Result<String, String>;
    fn send(&mut self, data: &Universe) -> Result<(), String>;
    fn close(&mut self);
}

pub(super) fn spawn(
    cfg: DmxOutputConfig,
    shared: Arc<Shared>,
    stop: Arc<AtomicBool>,
    status: Arc<Mutex<StatusCell>>,
    predecessors: Vec<JoinHandle<()>>,
) -> Option<JoinHandle<()>> {
    let name = format!("dmx-{}", cfg.id);
    let st = status.clone();
    let res = std::thread::Builder::new().name(name).spawn(move || {
        // A previous worker on the same serial port must release it first.
        for p in predecessors {
            let _ = p.join();
        }
        let universe = cfg.universe.clamp(1, u16::MAX as u32) as u16;
        let transport: Result<Box<dyn Transport>, String> = match cfg.kind {
            OutputKind::EnttecPro => serial_port_name(&cfg).map(|p| Box::new(EnttecPro::new(p)) as Box<dyn Transport>),
            OutputKind::OpenDmx => serial_port_name(&cfg).map(|p| Box::new(OpenDmx::new(p)) as Box<dyn Transport>),
            OutputKind::Artnet => {
                let pa = cfg.remote_universe.unwrap_or(universe as u32 - 1).min(0x7FFF) as u16;
                Ok(Box::new(ArtNet::new(cfg.host.clone(), pa)))
            }
            OutputKind::Sacn => {
                let u = cfg.remote_universe.unwrap_or(universe as u32).clamp(1, 63999) as u16;
                Ok(Box::new(Sacn::new(cfg.host.clone(), u, shared.cid)))
            }
            OutputKind::Unknown => Err("unsupported output kind".into()),
        };
        match transport {
            Ok(t) => run(t, universe, &shared, &stop, &status),
            Err(e) => set_status(&status, false, e),
        }
    });
    match res {
        Ok(h) => Some(h),
        Err(e) => {
            set_status(&st, false, format!("cannot start output thread: {e}"));
            None
        }
    }
}

fn serial_port_name(cfg: &DmxOutputConfig) -> Result<String, String> {
    match cfg.port.as_deref().map(str::trim) {
        Some(p) if !p.is_empty() => Ok(p.to_string()),
        _ => Err("no serial port selected".into()),
    }
}

fn set_status(status: &Mutex<StatusCell>, ok: bool, message: String) {
    let mut s = status.lock();
    s.ok = ok;
    s.message = message;
    if !ok {
        s.fps = 0.0;
    }
}

/// Sleeps up to `d`, returning early (true) when `stop` is set.
fn sleep_interruptible(d: Duration, stop: &AtomicBool) -> bool {
    let end = Instant::now() + d;
    loop {
        if stop.load(Ordering::Relaxed) {
            return true;
        }
        let now = Instant::now();
        if now >= end {
            return false;
        }
        std::thread::sleep((end - now).min(Duration::from_millis(50)));
    }
}

fn run(mut transport: Box<dyn Transport>, universe: u16, shared: &Shared, stop: &AtomicBool, status: &Mutex<StatusCell>) {
    let mut data: Universe = [0; DMX_SLOTS];
    let mut connected = false;
    let mut ticker = Ticker::new(shared.rate_hz.load(Ordering::Relaxed));
    let mut last_kick = shared.kick.load(Ordering::Relaxed);
    let mut fps_window_start = Instant::now();
    let mut fps_frames: u32 = 0;

    'main: while !stop.load(Ordering::Relaxed) {
        if !connected {
            match transport.open() {
                Ok(msg) => {
                    connected = true;
                    set_status(status, true, msg);
                    ticker.reset();
                    fps_window_start = Instant::now();
                    fps_frames = 0;
                }
                Err(e) => {
                    set_status(status, false, format!("{e} (retrying)"));
                    if sleep_interruptible(RECONNECT_DELAY, stop) {
                        break 'main;
                    }
                    continue 'main;
                }
            }
        }

        // Wait for the next deadline (or an immediate-send request).
        ticker.set_rate(shared.rate_hz.load(Ordering::Relaxed));
        let mut kicked = false;
        loop {
            if stop.load(Ordering::Relaxed) {
                break 'main;
            }
            let k = shared.kick.load(Ordering::Relaxed);
            if k != last_kick {
                last_kick = k;
                kicked = true;
                break;
            }
            let now = Instant::now();
            let deadline = ticker.deadline();
            if now >= deadline {
                break;
            }
            std::thread::sleep((deadline - now).min(WAIT_SLICE));
        }

        shared.read_universe(universe, &mut data);
        match transport.send(&data) {
            Ok(()) => {
                fps_frames += 1;
                let mut s = status.lock();
                s.frames_sent += 1;
                let el = fps_window_start.elapsed();
                if el >= Duration::from_secs(1) {
                    s.fps = fps_frames as f32 / el.as_secs_f32();
                    fps_frames = 0;
                    fps_window_start = Instant::now();
                }
            }
            Err(e) => {
                transport.close();
                connected = false;
                set_status(status, false, format!("{e} (reconnecting)"));
                if sleep_interruptible(RECONNECT_DELAY, stop) {
                    break 'main;
                }
                continue 'main;
            }
        }
        if kicked {
            ticker.reset();
        } else {
            ticker.advance();
        }
    }
    transport.close();
}

// ---------------------------------------------------------------------------------------------
// Enttec DMX USB Pro (label 6)
// ---------------------------------------------------------------------------------------------

struct EnttecPro {
    port_name: String,
    port: Option<Box<dyn serialport::SerialPort>>,
    msg: Box<[u8; protocol::ENTTEC_DMX_MSG_LEN]>,
}

impl EnttecPro {
    fn new(port_name: String) -> Self {
        EnttecPro { port_name, port: None, msg: Box::new([0; protocol::ENTTEC_DMX_MSG_LEN]) }
    }
}

/// Asks the widget for its serial number and parameters (cheap identification; clones may not answer).
fn enttec_identify(port: &mut dyn serialport::SerialPort) -> Option<String> {
    let _ = port.clear(serialport::ClearBuffer::Input);
    let mut req = protocol::enttec_get_serial_request();
    req.extend(protocol::enttec_get_params_request());
    port.write_all(&req).ok()?;
    let _ = port.flush();
    let mut buf = Vec::with_capacity(64);
    let end = Instant::now() + Duration::from_millis(200);
    let mut chunk = [0u8; 64];
    let mut serial = None;
    let mut params = None;
    while Instant::now() < end && (serial.is_none() || params.is_none()) {
        match port.read(&mut chunk) {
            Ok(n) if n > 0 => buf.extend_from_slice(&chunk[..n]),
            Ok(_) => {}
            Err(ref e) if e.kind() == std::io::ErrorKind::TimedOut => {}
            Err(_) => break,
        }
        serial = protocol::enttec_find_reply(&buf, protocol::ENTTEC_LABEL_GET_SERIAL).and_then(protocol::enttec_decode_serial);
        params = protocol::enttec_find_reply(&buf, protocol::ENTTEC_LABEL_GET_PARAMS).and_then(protocol::enttec_decode_params);
    }
    match (serial, params) {
        (None, None) => None,
        (s, p) => {
            let mut out = String::from("DMX USB Pro");
            if let Some(s) = s {
                out.push_str(&format!(" SN {s}"));
            }
            if let Some(p) = p {
                out.push_str(&format!(" fw {}.{}", p.firmware >> 8, p.firmware & 0xFF));
            }
            Some(out)
        }
    }
}

impl Transport for EnttecPro {
    fn open(&mut self) -> Result<String, String> {
        let mut port = serialport::new(&self.port_name, 115_200)
            .timeout(Duration::from_millis(50))
            .open()
            .map_err(|e| format!("{}: {e}", self.port_name))?;
        let ident = enttec_identify(port.as_mut());
        port.set_timeout(Duration::from_millis(500)).map_err(|e| format!("{}: {e}", self.port_name))?;
        self.port = Some(port);
        Ok(match ident {
            Some(i) => format!("{}: {i}", self.port_name),
            None => format!("{}: connected (no widget reply — is this an Open DMX interface?)", self.port_name),
        })
    }

    fn send(&mut self, data: &Universe) -> Result<(), String> {
        let port = self.port.as_mut().ok_or("not connected")?;
        protocol::enttec_dmx_into(&mut self.msg, data);
        port.write_all(&self.msg[..]).map_err(|e| format!("{}: {e}", self.port_name))
    }

    fn close(&mut self) {
        self.port = None;
    }
}

// ---------------------------------------------------------------------------------------------
// Enttec Open DMX / plain FTDI (break + MAB + 513 bytes at 250 kbaud 8N2)
// ---------------------------------------------------------------------------------------------

/// Break >= 88 µs (we use a comfortable 120 µs, the USB round trip of the break request adds more).
const OPEN_DMX_BREAK: Duration = Duration::from_micros(120);
/// Mark after break >= 8 µs.
const OPEN_DMX_MAB: Duration = Duration::from_micros(16);
/// Time on the wire for 513 slots × 11 bits at 250 kbaud (= 22.57 ms) plus margin: the next break
/// must not start while the chip FIFO is still shifting the previous packet out.
const OPEN_DMX_PACKET_TIME: Duration = Duration::from_micros(23_000);

struct OpenDmx {
    port_name: String,
    port: Option<Box<dyn serialport::SerialPort>>,
    buf: Box<[u8; DMX_SLOTS + 1]>,
    last_write: Option<Instant>,
}

impl OpenDmx {
    fn new(port_name: String) -> Self {
        OpenDmx { port_name, port: None, buf: Box::new([0; DMX_SLOTS + 1]), last_write: None }
    }
}

impl Transport for OpenDmx {
    fn open(&mut self) -> Result<String, String> {
        let port = serialport::new(&self.port_name, 250_000)
            .data_bits(serialport::DataBits::Eight)
            .parity(serialport::Parity::None)
            .stop_bits(serialport::StopBits::Two)
            .flow_control(serialport::FlowControl::None)
            .timeout(Duration::from_millis(500))
            .open()
            .map_err(|e| format!("{}: {e}", self.port_name))?;
        let _ = port.clear(serialport::ClearBuffer::All);
        self.port = Some(port);
        self.last_write = None;
        Ok(format!("{}: Open DMX 250k 8N2", self.port_name))
    }

    fn send(&mut self, data: &Universe) -> Result<(), String> {
        let port = self.port.as_mut().ok_or("not connected")?;
        let err = |e: &dyn std::fmt::Display| format!("{}: {e}", self.port_name);
        if let Some(t) = self.last_write {
            spin_until_or_sleep(t + OPEN_DMX_PACKET_TIME);
        }
        self.buf[0] = 0; // start code
        self.buf[1..].copy_from_slice(data);
        port.set_break().map_err(|e| err(&e))?;
        spin_for(OPEN_DMX_BREAK);
        port.clear_break().map_err(|e| err(&e))?;
        spin_for(OPEN_DMX_MAB);
        self.last_write = Some(Instant::now());
        port.write_all(&self.buf[..]).map_err(|e| err(&e))?;
        // waits until the driver has handed the bytes to the device
        port.flush().map_err(|e| err(&e))?;
        Ok(())
    }

    fn close(&mut self) {
        self.port = None;
    }
}

/// Waits until `t`: OS sleep for most of it, spin for the last ~1 ms.
fn spin_until_or_sleep(t: Instant) {
    let now = Instant::now();
    if t > now + Duration::from_millis(2) {
        std::thread::sleep(t - now - Duration::from_millis(1));
    }
    spin_until(t);
}

// ---------------------------------------------------------------------------------------------
// Art-Net (ArtDmx, UDP 6454)
// ---------------------------------------------------------------------------------------------

fn resolve(host: &str, default_port: u16) -> Result<SocketAddr, String> {
    let h = host.trim();
    let with_port = if h.parse::<SocketAddr>().is_ok() || (h.contains(':') && !h.contains("::")) {
        h.to_string()
    } else {
        format!("{h}:{default_port}")
    };
    with_port
        .to_socket_addrs()
        .map_err(|e| format!("cannot resolve {h}: {e}"))?
        .find(|a| a.is_ipv4())
        .ok_or_else(|| format!("no IPv4 address for {h}"))
}

struct ArtNet {
    host: Option<String>,
    port_address: u16,
    socket: Option<(UdpSocket, SocketAddr)>,
    seq: u8,
    pkt: Box<[u8; protocol::ARTDMX_LEN]>,
}

impl ArtNet {
    fn new(host: Option<String>, port_address: u16) -> Self {
        ArtNet { host, port_address, socket: None, seq: 0, pkt: Box::new([0; protocol::ARTDMX_LEN]) }
    }
}

impl Transport for ArtNet {
    fn open(&mut self) -> Result<String, String> {
        let host = self.host.as_deref().map(str::trim).filter(|h| !h.is_empty()).unwrap_or("255.255.255.255");
        let target = resolve(host, protocol::ARTNET_PORT)?;
        let sock = UdpSocket::bind("0.0.0.0:0").map_err(|e| format!("Art-Net socket: {e}"))?;
        sock.set_broadcast(true).map_err(|e| format!("Art-Net socket: {e}"))?;
        self.socket = Some((sock, target));
        let pa = self.port_address;
        Ok(format!("Art-Net → {target} (net {} sub {} uni {})", pa >> 8, (pa >> 4) & 0xF, pa & 0xF))
    }

    fn send(&mut self, data: &Universe) -> Result<(), String> {
        let (sock, target) = self.socket.as_ref().ok_or("not connected")?;
        self.seq = protocol::artnet_next_sequence(self.seq);
        protocol::artdmx_into(&mut self.pkt, self.seq, 0, self.port_address, data);
        sock.send_to(&self.pkt[..], target).map(|_| ()).map_err(|e| format!("Art-Net send to {target}: {e}"))
    }

    fn close(&mut self) {
        self.socket = None;
    }
}

// ---------------------------------------------------------------------------------------------
// sACN / E1.31 (UDP 5568, multicast 239.255.hi.lo or unicast)
// ---------------------------------------------------------------------------------------------

struct Sacn {
    host: Option<String>,
    universe: u16,
    cid: [u8; 16],
    socket: Option<(UdpSocket, SocketAddr)>,
    seq: u8,
    pkt: Box<[u8; protocol::SACN_PACKET_LEN]>,
}

impl Sacn {
    fn new(host: Option<String>, universe: u16, cid: [u8; 16]) -> Self {
        Sacn { host, universe, cid, socket: None, seq: 0, pkt: Box::new([0; protocol::SACN_PACKET_LEN]) }
    }
}

impl Transport for Sacn {
    fn open(&mut self) -> Result<String, String> {
        let target = match self.host.as_deref().map(str::trim).filter(|h| !h.is_empty()) {
            Some(h) => resolve(h, protocol::SACN_PORT)?,
            None => SocketAddr::from((protocol::sacn_multicast_addr(self.universe), protocol::SACN_PORT)),
        };
        let sock = UdpSocket::bind("0.0.0.0:0").map_err(|e| format!("sACN socket: {e}"))?;
        if target.ip().is_multicast() {
            let _ = sock.set_multicast_ttl_v4(8);
            let _ = sock.set_multicast_loop_v4(true);
        } else {
            let _ = sock.set_broadcast(true);
        }
        protocol::sacn_header_into(&mut self.pkt, &self.cid, protocol::SACN_SOURCE_NAME, protocol::SACN_DEFAULT_PRIORITY, self.universe);
        self.socket = Some((sock, target));
        Ok(format!("sACN universe {} → {target}", self.universe))
    }

    fn send(&mut self, data: &Universe) -> Result<(), String> {
        let (sock, target) = self.socket.as_ref().ok_or("not connected")?;
        self.seq = self.seq.wrapping_add(1);
        protocol::sacn_frame_into(&mut self.pkt, self.seq, data);
        sock.send_to(&self.pkt[..], target).map(|_| ()).map_err(|e| format!("sACN send to {target}: {e}"))
    }

    fn close(&mut self) {
        self.socket = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_hosts() {
        assert_eq!(resolve("2.255.255.255", 6454).unwrap(), "2.255.255.255:6454".parse().unwrap());
        assert_eq!(resolve(" 10.0.0.5:7000 ", 6454).unwrap(), "10.0.0.5:7000".parse().unwrap());
        assert_eq!(resolve("localhost", 5568).unwrap().port(), 5568);
    }
}
