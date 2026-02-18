use rodio::{Decoder, Source};
use serde::Serialize;
use std::fs::File;
use std::io::BufReader;
use std::path::Path;

const FRAMES_PER_BUCKET: usize = 1024;
const MAX_POINTS: usize = 2048;

#[derive(Clone, Serialize)]
pub struct Waveform {
    peaks: Vec<f32>,
    rms: Vec<f32>,
    duration: f32,
}

pub fn build_waveform(path: &Path) -> Result<Waveform, String> {
    let file = File::open(path).map_err(|err| {
        format!(
            "No se pudo abrir el archivo de audio '{}': {}",
            path.display(),
            err
        )
    })?;
    let reader = BufReader::new(file);
    let decoder = Decoder::new(reader)
        .map_err(|err| format!("No se pudo decodificar '{}': {}", path.display(), err))?;

    let channels = decoder.channels() as usize;
    if channels == 0 {
        return Err("El archivo de audio no tiene canales validos".to_string());
    }

    let sample_rate = decoder.sample_rate();
    let mut peaks = Vec::new();
    let mut rms = Vec::new();
    let mut total_frames: u64 = 0;

    let mut frame_sum = 0.0f32;
    let mut frame_count = 0usize;

    let mut max = 0.0f32;
    let mut sum_sq = 0.0f32;
    let mut bucket_frames = 0usize;

    for sample in decoder.convert_samples::<f32>() {
        frame_sum += sample;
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

    if bucket_frames > 0 {
        peaks.push(max.min(1.0));
        let rms_value = (sum_sq / bucket_frames as f32).sqrt().min(1.0);
        rms.push(rms_value);
    }

    if peaks.is_empty() {
        peaks.push(0.0);
        rms.push(0.0);
    }

    if peaks.len() > MAX_POINTS {
        peaks = downsample_max(&peaks, MAX_POINTS);
        rms = downsample_avg(&rms, MAX_POINTS);
    }

    let duration = if sample_rate > 0 {
        total_frames as f32 / sample_rate as f32
    } else {
        0.0
    };

    Ok(Waveform { peaks, rms, duration })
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
