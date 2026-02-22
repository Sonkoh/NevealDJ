use serde::Serialize;
use std::fs::File;
use std::path::Path;
use std::time::UNIX_EPOCH;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::{MediaSourceStream, MediaSourceStreamOptions};
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::default::get_probe;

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
    let mss = MediaSourceStream::new(Box::new(file), MediaSourceStreamOptions::default());
    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    let probed = get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .ok()?;
    let format = probed.format;
    let track = format.default_track()?;
    let params = &track.codec_params;

    if let (Some(n_frames), Some(sample_rate)) = (params.n_frames, params.sample_rate) {
        if sample_rate > 0 {
            return Some(n_frames as f64 / sample_rate as f64);
        }
    }

    None
}
