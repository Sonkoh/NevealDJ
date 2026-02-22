use crate::dj::cache_path::cache_subdir;
use serde::{Deserialize, Serialize};
use std::cmp::max;
use std::fs::File;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::{MediaSourceStream, MediaSourceStreamOptions};
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::default::{get_codecs, get_probe};

const FRAMES_PER_BUCKET: usize = 1024;
pub const DEFAULT_MAX_POINTS: usize = 2048;
const WAVEFORM_CACHE_VERSION: u8 = 2;
const WAVEFORM_CACHE_DIR: &str = "waveform_preview";

#[derive(Clone, Serialize)]
pub struct Waveform {
    peaks: Vec<f32>,
    rms: Vec<f32>,
    duration: f32,
}

#[derive(Serialize, Deserialize)]
struct WaveformCache {
    v: u8,
    mtime_ms: u64,
    peaks: Vec<f32>,
    rms: Vec<f32>,
    duration: f32,
}

pub fn build_waveform(path: &Path) -> Result<Waveform, String> {
    build_waveform_with_limit(path, DEFAULT_MAX_POINTS)
}

pub fn build_waveform_with_limit(path: &Path, max_points: usize) -> Result<Waveform, String> {
    let max_points = if max_points == 0 {
        DEFAULT_MAX_POINTS
    } else {
        max_points
    };

    if let Some(cached) = load_cached_waveform(path, max_points) {
        return Ok(cached);
    }

    let waveform = build_waveform_uncached(path)?;
    let cache_points = max(DEFAULT_MAX_POINTS, max_points);
    let cached_waveform = downsample_waveform(&waveform, cache_points);
    store_waveform_cache(path, &cached_waveform);

    if cached_waveform.peaks.len() > max_points {
        return Ok(downsample_waveform(&cached_waveform, max_points));
    }

    Ok(cached_waveform)
}

fn build_waveform_uncached(path: &Path) -> Result<Waveform, String> {
    let file = File::open(path).map_err(|err| {
        format!(
            "No se pudo abrir el archivo de audio '{}': {}",
            path.display(),
            err
        )
    })?;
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
        .map_err(|err| {
            format!(
                "No se pudo leer el archivo de audio '{}': {}",
                path.display(),
                err
            )
        })?;
    let mut format = probed.format;

    let track = format
        .default_track()
        .ok_or_else(|| "El archivo de audio no tiene pistas validas".to_string())?;
    let track_id = track.id;
    let codec_params = track.codec_params.clone();

    let mut decoder = get_codecs()
        .make(&codec_params, &DecoderOptions::default())
        .map_err(|err| {
            format!(
                "No se pudo crear el decoder de '{}': {}",
                path.display(),
                err
            )
        })?;

    let mut peaks = Vec::new();
    let mut rms = Vec::new();
    let mut total_frames: u64 = 0;
    let mut sample_rate = track.codec_params.sample_rate;

    let mut frame_sum = 0.0f32;
    let mut frame_count = 0usize;

    let mut max = 0.0f32;
    let mut sum_sq = 0.0f32;
    let mut bucket_frames = 0usize;

    loop {
        match format.next_packet() {
            Ok(packet) => {
                if packet.track_id() != track_id {
                    continue;
                }

                let decoded = match decoder.decode(&packet) {
                    Ok(decoded) => decoded,
                    Err(SymphoniaError::DecodeError(_)) => continue,
                    Err(SymphoniaError::IoError(err)) if err.kind() == ErrorKind::UnexpectedEof => {
                        break;
                    }
                    Err(err) => {
                        return Err(format!(
                            "No se pudo decodificar '{}': {}",
                            path.display(),
                            err
                        ));
                    }
                };

                let spec = *decoded.spec();
                if sample_rate.is_none() {
                    sample_rate = Some(spec.rate);
                }

                let mut sample_buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
                sample_buf.copy_interleaved_ref(decoded);

                let channels = spec.channels.count();
                if channels == 0 {
                    return Err("El archivo de audio no tiene canales validos".to_string());
                }

                for sample in sample_buf.samples() {
                    frame_sum += *sample;
                    frame_count += 1;

                    if frame_count == channels {
                        let mono = frame_sum / channels as f32;
                        frame_sum = 0.0;
                        frame_count = 0;

                        let abs = mono.abs();
                        if abs > max {
                            max = abs;
                        }
                        sum_sq += mono * mono;
                        bucket_frames += 1;
                        total_frames += 1;

                        if bucket_frames >= FRAMES_PER_BUCKET {
                            peaks.push(max.min(1.0));
                            let rms_value = (sum_sq / bucket_frames as f32).sqrt().min(1.0);
                            rms.push(rms_value);
                            max = 0.0;
                            sum_sq = 0.0;
                            bucket_frames = 0;
                        }
                    }
                }
            }
            Err(SymphoniaError::IoError(err)) if err.kind() == ErrorKind::UnexpectedEof => {
                break;
            }
            Err(err) => {
                return Err(format!(
                    "No se pudo leer el archivo de audio '{}': {}",
                    path.display(),
                    err
                ));
            }
        }
    }

    if bucket_frames > 0 {
        peaks.push(max.min(1.0));
        let rms_value = (sum_sq / bucket_frames as f32).sqrt().min(1.0);
        rms.push(rms_value);
    }

    if peaks.is_empty() {
        peaks.push(0.0);
        rms.push(0.0);
    }

    let duration = if let Some(sr) = sample_rate {
        if sr > 0 {
            total_frames as f32 / sr as f32
        } else {
            0.0
        }
    } else {
        0.0
    };

    Ok(Waveform {
        peaks,
        rms,
        duration,
    })
}

fn load_cached_waveform(path: &Path, max_points: usize) -> Option<Waveform> {
    let mtime_ms = file_mtime_ms(path)?;
    let cache_path = waveform_cache_path(path).ok()?;
    let payload = std::fs::read_to_string(cache_path).ok()?;
    let cache: WaveformCache = serde_json::from_str(&payload).ok()?;

    if cache.v != WAVEFORM_CACHE_VERSION {
        return None;
    }
    if cache.mtime_ms != mtime_ms {
        return None;
    }
    if cache.peaks.len() != cache.rms.len() || cache.peaks.is_empty() {
        return None;
    }

    let waveform = Waveform {
        peaks: cache.peaks,
        rms: cache.rms,
        duration: cache.duration,
    };

    if waveform.peaks.len() > max_points {
        return Some(downsample_waveform(&waveform, max_points));
    }

    Some(waveform)
}

fn store_waveform_cache(path: &Path, waveform: &Waveform) {
    let mtime_ms = match file_mtime_ms(path) {
        Some(value) => value,
        None => return,
    };

    let cache = WaveformCache {
        v: WAVEFORM_CACHE_VERSION,
        mtime_ms,
        peaks: waveform.peaks.clone(),
        rms: waveform.rms.clone(),
        duration: waveform.duration,
    };

    let payload = match serde_json::to_string(&cache) {
        Ok(json) => json,
        Err(_) => return,
    };

    let cache_path = match waveform_cache_path(path) {
        Ok(path_buf) => path_buf,
        Err(_) => return,
    };

    if let Some(parent) = cache_path.parent() {
        if std::fs::create_dir_all(parent).is_err() {
            return;
        }
    }

    let _ = std::fs::write(cache_path, payload);
}

fn file_mtime_ms(path: &Path) -> Option<u64> {
    let metadata = std::fs::metadata(path).ok()?;
    let modified = metadata.modified().ok()?;
    let duration = modified.duration_since(UNIX_EPOCH).ok()?;
    Some(duration.as_millis() as u64)
}

fn waveform_cache_path(path: &Path) -> Result<PathBuf, String> {
    let canonical = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let key = blake3::hash(canonical.to_string_lossy().as_bytes())
        .to_hex()
        .to_string();
    Ok(cache_subdir(WAVEFORM_CACHE_DIR)?.join(format!("{}.json", key)))
}

fn downsample_waveform(waveform: &Waveform, max_points: usize) -> Waveform {
    if waveform.peaks.len() <= max_points {
        return waveform.clone();
    }

    let peaks = downsample_max(&waveform.peaks, max_points);
    let rms = downsample_avg(&waveform.rms, max_points);

    Waveform {
        peaks,
        rms,
        duration: waveform.duration,
    }
}

fn downsample_max(values: &[f32], max_points: usize) -> Vec<f32> {
    if values.len() <= max_points {
        return values.to_vec();
    }

    let bucket = (values.len() as f32 / max_points as f32).ceil() as usize;
    values
        .chunks(bucket)
        .map(|chunk| {
            chunk
                .iter()
                .copied()
                .fold(0.0_f32, |acc, value| acc.max(value))
        })
        .collect()
}

fn downsample_avg(values: &[f32], max_points: usize) -> Vec<f32> {
    if values.len() <= max_points {
        return values.to_vec();
    }

    let bucket = (values.len() as f32 / max_points as f32).ceil() as usize;
    values
        .chunks(bucket)
        .map(|chunk| {
            let sum: f32 = chunk.iter().copied().sum();
            (sum / chunk.len() as f32).min(1.0)
        })
        .collect()
}
