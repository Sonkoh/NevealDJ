use serde::Serialize;

#[cfg(target_os = "windows")]
use std::collections::HashMap;
#[cfg(target_os = "windows")]
use std::process::Command;
#[cfg(target_os = "windows")]
use toy_arms::external::{read, Process};
#[cfg(target_os = "windows")]
use winapi::ctypes::c_void;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RekordboxDeckTime {
    pub deck: u8,
    pub elapsed_seconds: f32,
    pub track_title: String,
}

fn normalize_rekordbox_version(value: &str) -> Option<&'static str> {
    let trimmed = value.trim();
    if trimmed.starts_with("7.2.2") {
        return Some("7.2.2");
    }
    if trimmed.starts_with("6.8.5") {
        return Some("6.8.5");
    }
    None
}

#[cfg(target_os = "windows")]
fn detect_rekordbox_version() -> Result<Option<String>, String> {
    let script = r#"
$processes = Get-Process -Name rekordbox* -ErrorAction SilentlyContinue
if (-not $processes) { return }
foreach ($process in $processes) {
    if (-not $process.Path) { continue }
    $file = Get-Item -LiteralPath $process.Path -ErrorAction SilentlyContinue
    if (-not $file) { continue }
    $version = $file.VersionInfo.ProductVersion
    if (-not $version) { continue }
    if ($version -like '7.2.2*') { Write-Output '7.2.2'; return }
    if ($version -like '6.8.5*') { Write-Output '6.8.5'; return }
}
"#;

    let output = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .output()
        .map_err(|error| format!("failed to inspect rekordbox process: {}", error))?;

    if !output.status.success() {
        return Ok(None);
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    for line in stdout.lines() {
        if let Some(version) = normalize_rekordbox_version(line) {
            return Ok(Some(version.to_string()));
        }
    }

    Ok(None)
}

#[cfg(not(target_os = "windows"))]
fn detect_rekordbox_version() -> Result<Option<String>, String> {
    Ok(None)
}

#[tauri::command]
pub async fn get_rekordbox_version() -> Result<Option<String>, String> {
    detect_rekordbox_version()
}

#[cfg(target_os = "windows")]
// Offsets based on public offset data from:
// https://github.com/Sonkoh/rekordbox_data
const OFFSETS_DATA: &str = r#"
7.2.2
05737C48 20 278 124

0564B038 0 2B0 1A0
0564B038 0 2B0 130
05737C48 20 410 80 168 F0 0
057696B8 8 3F0 0

0564B038 8 2B0 1A0
0564B038 8 2B0 130
05737C48 20 410 88 168 F0 0
057696B8 10 3F0 0

0564B038 10 2B0 1A0
0564B038 10 2B0 130
05737C48 20 410 90 168 F0 0
057696B8 18 3F0 0

0564B038 18 2B0 1A0
0564B038 18 2B0 130
05737C48 20 410 98 168 F0 0
057696B8 20 3F0 0



6.8.5
0442C088 0 220 1068

0444BDF8 0 238 198
0443F630 110 1E1C
0443F630 110 1E18
0443F630 110 1BC
0444BDF8 0 238 130
0443F630 830 E0 0

0444BDF8 8 238 198
0443F630 118 1E1C
0443F630 118 1E18
0443F630 118 1BC
0444BDF8 8 238 130
0443F630 838 E0 0

0444BDF8 10 238 198
0443F630 120 1E1C
0443F630 120 1E18
0443F630 120 1BC
0444BDF8 10 238 130
0443F630 840 E0 0

0444BDF8 18 238 198
0443F630 128 1E1C
0443F630 128 1E18
0443F630 128 1BC
0444BDF8 18 238 130
0443F630 848 E0 0
"#;

#[cfg(target_os = "windows")]
#[derive(Clone, Debug)]
struct Pointer {
    offsets: Vec<usize>,
    final_offset: usize,
}

#[cfg(target_os = "windows")]
#[derive(Clone, Debug)]
struct DeckPointers {
    sample_position: Pointer,
    track_info: Pointer,
}

#[cfg(target_os = "windows")]
fn parse_pointer(input: &str) -> Result<Pointer, String> {
    let parts = input
        .split_whitespace()
        .map(|raw| usize::from_str_radix(raw, 16).map_err(|_| format!("invalid pointer hex: {}", raw)))
        .collect::<Result<Vec<_>, _>>()?;
    if parts.len() < 2 {
        return Err("invalid pointer format".to_string());
    }
    let final_offset = *parts.last().ok_or("missing final offset".to_string())?;
    Ok(Pointer {
        offsets: parts[..parts.len() - 1].to_vec(),
        final_offset,
    })
}

#[cfg(target_os = "windows")]
fn split_offset_blocks(source: &str) -> Vec<Vec<String>> {
    let mut blocks = Vec::<Vec<String>>::new();
    let mut current = Vec::<String>::new();
    let mut empty_lines = 0usize;

    for raw_line in source.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            empty_lines += 1;
            if empty_lines >= 2 && !current.is_empty() {
                blocks.push(current);
                current = Vec::new();
            }
            continue;
        }
        empty_lines = 0;
        if line.starts_with('#') {
            continue;
        }
        current.push(line.to_string());
    }

    if !current.is_empty() {
        blocks.push(current);
    }

    blocks
}

#[cfg(target_os = "windows")]
fn parse_offsets() -> Result<HashMap<String, Vec<DeckPointers>>, String> {
    let mut versions = HashMap::<String, Vec<DeckPointers>>::new();
    for block in split_offset_blocks(OFFSETS_DATA) {
        if block.len() < 6 {
            continue;
        }
        let version = block[0].clone();
        let rows = &block[2..];
        if rows.is_empty() {
            continue;
        }

        let lines_per_deck = if rows.len() % 7 == 0 {
            7
        } else if rows.len() % 6 == 0 {
            6
        } else if rows.len() % 5 == 0 {
            5
        } else if rows.len() % 4 == 0 {
            4
        } else {
            return Err(format!("invalid offset rows for version {}", version));
        };

        let mut decks = Vec::<DeckPointers>::new();
        for chunk in rows.chunks_exact(lines_per_deck) {
            let (sample_position, track_info) = if lines_per_deck == 4 || lines_per_deck == 5 {
                (parse_pointer(&chunk[1])?, parse_pointer(&chunk[2])?)
            } else {
                (parse_pointer(&chunk[4])?, parse_pointer(&chunk[5])?)
            };
            decks.push(DeckPointers {
                sample_position,
                track_info,
            });
        }

        versions.insert(version, decks);
    }

    Ok(versions)
}

#[cfg(target_os = "windows")]
fn resolve_pointer_address(handle: *mut c_void, base: usize, pointer: &Pointer) -> Result<usize, String> {
    let mut address = base;
    for offset in &pointer.offsets {
        address = read::<usize>(handle, address + offset).map_err(|error| format!("{:?}", error))?;
    }
    Ok(address + pointer.final_offset)
}

#[cfg(target_os = "windows")]
fn read_pointer_value<T>(handle: *mut c_void, base: usize, pointer: &Pointer) -> Result<T, String> {
    let address = resolve_pointer_address(handle, base, pointer)?;
    read::<T>(handle, address).map_err(|error| format!("{:?}", error))
}

#[cfg(target_os = "windows")]
fn parse_track_title(raw: [u8; 200]) -> String {
    let text = raw
        .iter()
        .copied()
        .take_while(|byte| *byte != 0)
        .collect::<Vec<u8>>();
    let decoded = String::from_utf8(text).unwrap_or_default();
    decoded
        .lines()
        .next()
        .and_then(|line| line.split_once(": ").map(|(_, value)| value))
        .unwrap_or("")
        .to_string()
}

#[cfg(target_os = "windows")]
fn collect_deck_times(version: &str) -> Result<Vec<RekordboxDeckTime>, String> {
    let versions = parse_offsets()?;
    let Some(layout) = versions.get(version) else {
        return Ok(Vec::new());
    };

    let process = match Process::from_process_name("rekordbox.exe") {
        Ok(process) => process,
        Err(_) => return Ok(Vec::new()),
    };

    let handle = process.process_handle;
    let base = match process.get_module_base("rekordbox.exe") {
        Ok(base) => base,
        Err(_) => return Ok(Vec::new()),
    };

    let mut decks = Vec::<RekordboxDeckTime>::with_capacity(layout.len());
    for (index, deck) in layout.iter().enumerate() {
        let elapsed_samples = read_pointer_value::<i64>(handle, base, &deck.sample_position).unwrap_or(0);
        let elapsed_seconds = (elapsed_samples as f32 / 44100.0).max(0.0);
        let raw_track = read_pointer_value::<[u8; 200]>(handle, base, &deck.track_info).unwrap_or([0; 200]);
        let track_title = parse_track_title(raw_track);
        decks.push(RekordboxDeckTime {
            deck: (index + 1) as u8,
            elapsed_seconds,
            track_title,
        });
    }

    Ok(decks)
}

#[cfg(not(target_os = "windows"))]
fn collect_deck_times(_version: &str) -> Result<Vec<RekordboxDeckTime>, String> {
    Ok(Vec::new())
}

#[tauri::command]
pub async fn get_rekordbox_deck_times(version: String) -> Result<Vec<RekordboxDeckTime>, String> {
    let Some(normalized) = normalize_rekordbox_version(&version) else {
        return Ok(Vec::new());
    };
    collect_deck_times(normalized).or(Ok(Vec::new()))
}
