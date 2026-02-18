use rodio::{Decoder, Source};
use serde::Serialize;
use std::fs::File;
use std::io::BufReader;
use std::path::Path;
use std::time::UNIX_EPOCH;

#[derive(Clone, Serialize)]
pub struct Track {
    path: String,
    title: String,
    artist: String,
    bpm: f64,
    duration: f64,
    created_at: u64,
}

impl Track {
    pub fn from_path(path: &Path) -> Self {
        let title = path
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "Unknown".to_string());

        let created_at = std::fs::metadata(path)
            .ok()
            .and_then(|m| m.created().or_else(|_| m.modified()).ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);

        let duration = read_duration_seconds(path).unwrap_or(0.0);

        Self {
            path: path.to_string_lossy().into_owned(),
            title,
            artist: String::new(),
            bpm: 0.0,
            duration,
            created_at,
        }
    }

    pub fn title(&self) -> &str {
        &self.title
    }

    pub fn path(&self) -> &str {
        &self.path
    }

    pub fn artist(&self) -> &str {
        &self.artist
    }

    pub fn bpm(&self) -> f64 {
        self.bpm
    }

    pub fn duration(&self) -> f64 {
        self.duration
    }

    pub fn created_at(&self) -> u64 {
        self.created_at
    }
}

fn read_duration_seconds(path: &Path) -> Option<f64> {
    let file = File::open(path).ok()?;
    let reader = BufReader::new(file);
    let decoder = Decoder::new(reader).ok()?;

    if let Some(duration) = decoder.total_duration() {
        return Some(duration.as_secs_f64());
    }

    let channels = decoder.channels() as usize;
    let sample_rate = decoder.sample_rate();
    if channels == 0 || sample_rate == 0 {
        return None;
    }

    let mut frames: u64 = 0;
    let mut channel_samples = 0usize;
    for _sample in decoder.convert_samples::<f32>() {
        channel_samples += 1;
        if channel_samples == channels {
            frames += 1;
            channel_samples = 0;
        }
    }

    Some(frames as f64 / sample_rate as f64)
}
