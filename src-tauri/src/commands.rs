//! Tauri commands (invoke names are the function names).

use crate::dmx::{DmxEngine, DmxOutputConfig, OutputStatus};
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, State};

/// Raw binary body: `u16 LE count` then `count × (u16 LE universe, 512 bytes)`.
#[tauri::command]
pub async fn dmx_frame(request: Request<'_>, engine: State<'_, DmxEngine>) -> Result<(), String> {
    match request.body() {
        InvokeBody::Raw(bytes) => engine.apply_frame(bytes).map(|_| ()),
        InvokeBody::Json(_) => Err("dmx_frame expects a raw binary body (Uint8Array)".into()),
    }
}

#[tauri::command]
pub async fn dmx_configure(outputs: Vec<DmxOutputConfig>, rate_hz: Option<u32>, engine: State<'_, DmxEngine>) -> Result<(), String> {
    engine.configure(outputs, rate_hz.unwrap_or(crate::dmx::DEFAULT_RATE_HZ));
    Ok(())
}

#[tauri::command]
pub async fn dmx_status(engine: State<'_, DmxEngine>) -> Result<Vec<OutputStatus>, String> {
    Ok(engine.status())
}

/// Panic button: zero everything and send immediately. `hold: true` keeps outputs at zero (ignoring
/// new frames) until called with `hold: false`; no argument = momentary.
#[tauri::command]
pub async fn dmx_blackout_all(hold: Option<bool>, engine: State<'_, DmxEngine>) -> Result<(), String> {
    engine.blackout(hold);
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SerialPortInfo {
    pub name: String,
    pub description: String,
    pub vid: Option<u16>,
    pub pid: Option<u16>,
    pub serial_number: Option<String>,
    pub manufacturer: Option<String>,
    pub likely_dmx: bool,
}

const FTDI_VID: u16 = 0x0403;

#[tauri::command]
pub async fn list_serial_ports() -> Result<Vec<SerialPortInfo>, String> {
    let ports = serialport::available_ports().map_err(|e| e.to_string())?;
    let mut out: Vec<SerialPortInfo> = ports
        .into_iter()
        .map(|p| match p.port_type {
            serialport::SerialPortType::UsbPort(u) => {
                let text = format!("{} {}", u.product.as_deref().unwrap_or(""), u.manufacturer.as_deref().unwrap_or("")).to_lowercase();
                let likely = u.vid == FTDI_VID || ["dmx", "enttec", "dmxking"].iter().any(|k| text.contains(k));
                SerialPortInfo {
                    description: u.product.clone().unwrap_or_else(|| "USB serial".into()),
                    name: p.port_name,
                    vid: Some(u.vid),
                    pid: Some(u.pid),
                    serial_number: u.serial_number,
                    manufacturer: u.manufacturer,
                    likely_dmx: likely,
                }
            }
            other => SerialPortInfo {
                description: match other {
                    serialport::SerialPortType::BluetoothPort => "Bluetooth".into(),
                    serialport::SerialPortType::PciPort => "PCI serial".into(),
                    _ => "Serial port".into(),
                },
                name: p.port_name,
                vid: None,
                pid: None,
                serial_number: None,
                manufacturer: None,
                likely_dmx: false,
            },
        })
        .collect();
    out.sort_by(|a, b| b.likely_dmx.cmp(&a.likely_dmx).then_with(|| natural_key(&a.name).cmp(&natural_key(&b.name))));
    Ok(out)
}

/// "COM10" sorts after "COM9".
fn natural_key(s: &str) -> (String, u64) {
    let digits: String = s.chars().rev().take_while(|c| c.is_ascii_digit()).collect::<Vec<_>>().into_iter().rev().collect();
    let prefix = s[..s.len() - digits.len()].to_string();
    (prefix, digits.parse().unwrap_or(0))
}

/// Writes atomically (temp file + rename) so a crash never leaves a truncated show file.
pub fn write_text_atomic(path: &Path, contents: &str) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        if !dir.as_os_str().is_empty() {
            std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        }
    }
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    std::fs::write(&tmp, contents.as_bytes()).map_err(|e| format!("{}: {e}", tmp.display()))?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("{}: {e}", path.display())
    })
}

#[tauri::command]
pub async fn save_text_file(path: String, contents: String) -> Result<(), String> {
    write_text_atomic(Path::new(&path), &contents)
}

#[tauri::command]
pub async fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))
}

#[tauri::command]
pub async fn app_data_dir(app: AppHandle) -> Result<String, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    Ok(dir.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomic_write_roundtrip() {
        let dir = std::env::temp_dir().join(format!("neveal2-test-{}", std::process::id()));
        let p = dir.join("sub").join("a.neveal");
        write_text_atomic(&p, "{\"a\":1}").unwrap();
        write_text_atomic(&p, "{\"a\":2}").unwrap();
        assert_eq!(std::fs::read_to_string(&p).unwrap(), "{\"a\":2}");
        assert!(!dir.join("sub").join("a.neveal.tmp").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn natural_sort() {
        let mut v = vec!["COM10", "COM3", "COM9"];
        v.sort_by_key(|s| natural_key(s));
        assert_eq!(v, vec!["COM3", "COM9", "COM10"]);
    }
}
