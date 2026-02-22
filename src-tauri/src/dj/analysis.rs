use crate::dj::cache_path::cache_root_dir;
use crate::dj::tempo::get_track_tempo;
use biquad::{Biquad, Coefficients, DirectForm1, Hertz, Type, Q_BUTTERWORTH_F32};
use memmap2::MmapOptions;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::{MediaSourceStream, MediaSourceStreamOptions};
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::default::{get_codecs, get_probe};
use tauri::{AppHandle, Emitter};

const WAVE_MAGIC: &[u8; 4] = b"NVWF";
const WAVE_VERSION: u16 = 1;
const BEATGRID_VERSION: u8 = 3;
const BYTES_PER_BLOCK: usize = 7;
const BASE_BLOCK_SIZE: u32 = 256;
const MAX_LEVELS: usize = 12;

static ANALYSIS_IN_PROGRESS: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();

#[derive(Serialize, Deserialize, Clone)]
pub struct BeatGrid {
    #[serde(default)]
    pub version: u8,
    pub bpm: f32,
    pub beats: Vec<f32>,
    pub downbeats: Vec<f32>,
    pub confidence: f32,
}

#[derive(Clone, Copy)]
struct BeatAlignmentEstimate {
    phase_seconds: f32,
    first_peak_seconds: Option<f32>,
}

#[derive(Clone, Copy)]
struct PeakCandidate {
    index: usize,
    score: f32,
    bin: usize,
}

#[derive(Serialize)]
pub struct TrackAnalysisMeta {
    pub hash: String,
    pub duration: f32,
    pub status: String,
    pub sample_rate: u32,
    pub level_block_sizes: Vec<u32>,
    pub level_block_counts: Vec<u32>,
}

#[derive(Serialize, Clone)]
pub struct AnalysisReadyPayload {
    pub hash: String,
}

#[derive(Clone)]
struct WaveLevelMeta {
    block_size: u32,
    block_count: u32,
    offset: u64,
}

#[derive(Clone)]
struct WaveCacheMeta {
    sample_rate: u32,
    duration: f32,
    levels: Vec<WaveLevelMeta>,
}

#[derive(Clone, Copy)]
struct WaveBlock {
    min: i16,
    max: i16,
    low: u8,
    mid: u8,
    high: u8,
}

impl WaveBlock {
    fn to_bytes(self) -> [u8; BYTES_PER_BLOCK] {
        let min = self.min.to_le_bytes();
        let max = self.max.to_le_bytes();
        [
            min[0], min[1], max[0], max[1], self.low, self.mid, self.high,
        ]
    }
}

pub fn analyze_track_async(app: AppHandle, path: String) -> Result<TrackAnalysisMeta, String> {
    let path_buf = PathBuf::from(&path);
    let key = track_hash(&path_buf)?;

    let in_progress = ANALYSIS_IN_PROGRESS.get_or_init(|| Mutex::new(HashSet::new()));
    let mut set = in_progress
        .lock()
        .map_err(|_| "No se pudo bloquear el estado de analisis".to_string())?;

    if let Some(meta) = read_existing_meta(&path_buf, &key) {
        return Ok(TrackAnalysisMeta {
            hash: key,
            duration: meta.duration,
            status: "ready".to_string(),
            sample_rate: meta.sample_rate,
            level_block_sizes: meta.levels.iter().map(|l| l.block_size).collect(),
            level_block_counts: meta.levels.iter().map(|l| l.block_count).collect(),
        });
    }

    if set.contains(&key) {
        return Ok(TrackAnalysisMeta {
            hash: key,
            duration: 0.0,
            status: "analyzing".to_string(),
            sample_rate: 0,
            level_block_sizes: Vec::new(),
            level_block_counts: Vec::new(),
        });
    }

    set.insert(key.clone());
    drop(set);

    let key_for_task = key.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let result = analyze_and_cache_track(&path_buf, &key_for_task);
        let in_progress = ANALYSIS_IN_PROGRESS.get_or_init(|| Mutex::new(HashSet::new()));
        if let Ok(mut guard) = in_progress.lock() {
            guard.remove(&key_for_task);
        }

        if result.is_ok() {
            let _ = app.emit(
                "analysis_ready",
                AnalysisReadyPayload {
                    hash: key_for_task.clone(),
                },
            );
        }
    });

    Ok(TrackAnalysisMeta {
        hash: key,
        duration: 0.0,
        status: "analyzing".to_string(),
        sample_rate: 0,
        level_block_sizes: Vec::new(),
        level_block_counts: Vec::new(),
    })
}

pub fn get_waveform_chunk(
    hash: &str,
    level: u32,
    start_block: i64,
    block_count: u32,
) -> Result<Vec<u8>, String> {
    let wave_path = cache_wave_path(hash)?;
    let file = File::open(&wave_path).map_err(|err| {
        format!(
            "No se pudo abrir cache waveform '{}': {}",
            wave_path.display(),
            err
        )
    })?;
    let mmap = unsafe { MmapOptions::new().map(&file) }.map_err(|err| {
        format!(
            "No se pudo mapear cache waveform '{}': {}",
            wave_path.display(),
            err
        )
    })?;

    let meta = parse_wave_header(&mmap)?;
    let level_index = level as usize;
    let level_meta = meta
        .levels
        .get(level_index)
        .ok_or_else(|| format!("Nivel de waveform invalido: {}", level))?;

    let start = start_block.max(0) as u32;
    if start >= level_meta.block_count || block_count == 0 {
        return Ok(Vec::new());
    }

    let available = level_meta.block_count - start;
    let count = available.min(block_count);
    let byte_start = level_meta.offset as usize + start as usize * BYTES_PER_BLOCK;
    let byte_len = count as usize * BYTES_PER_BLOCK;
    let byte_end = byte_start.saturating_add(byte_len);

    if byte_end > mmap.len() {
        return Err("El chunk solicitado excede el cache waveform".to_string());
    }

    Ok(mmap[byte_start..byte_end].to_vec())
}

pub fn get_beatgrid(hash: &str) -> Result<BeatGrid, String> {
    let path = cache_grid_path(hash)?;
    let bytes = std::fs::read(&path).map_err(|err| {
        format!(
            "No se pudo leer cache beatgrid '{}': {}",
            path.display(),
            err
        )
    })?;
    bincode::deserialize(&bytes).map_err(|err| format!("No se pudo parsear beatgrid: {}", err))
}

fn analyze_and_cache_track(path: &Path, hash: &str) -> Result<(), String> {
    let (sample_rate, duration, mono) = decode_mono(path)?;
    let levels = build_multilevel_blocks(&mono, sample_rate)?;
    write_wave_cache(hash, sample_rate, duration, &levels)?;
    write_beatgrid_cache(hash, path, duration, &mono, sample_rate)?;
    Ok(())
}

fn decode_mono(path: &Path) -> Result<(u32, f32, Vec<f32>), String> {
    let file = File::open(path)
        .map_err(|err| format!("No se pudo abrir el archivo '{}': {}", path.display(), err))?;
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
        .map_err(|err| format!("No se pudo leer el archivo '{}': {}", path.display(), err))?;
    let mut format = probed.format;

    let track = format
        .default_track()
        .ok_or_else(|| "El archivo de audio no tiene pistas validas".to_string())?;
    let track_id = track.id;
    let codec_params = track.codec_params.clone();

    let mut decoder = get_codecs()
        .make(&codec_params, &DecoderOptions::default())
        .map_err(|err| format!("No se pudo crear decoder '{}': {}", path.display(), err))?;

    let mut sample_rate = track.codec_params.sample_rate.unwrap_or(44_100);
    let mut mono = Vec::new();
    let mut frame_sum = 0.0_f32;
    let mut frame_count = 0usize;

    loop {
        match format.next_packet() {
            Ok(packet) => {
                if packet.track_id() != track_id {
                    continue;
                }

                let decoded = match decoder.decode(&packet) {
                    Ok(decoded) => decoded,
                    Err(SymphoniaError::DecodeError(_)) => continue,
                    Err(SymphoniaError::IoError(err))
                        if err.kind() == std::io::ErrorKind::UnexpectedEof =>
                    {
                        break;
                    }
                    Err(err) => {
                        return Err(format!(
                            "No se pudo decodificar '{}': {}",
                            path.display(),
                            err
                        ))
                    }
                };

                let spec = *decoded.spec();
                sample_rate = spec.rate;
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
                        mono.push(frame_sum / channels as f32);
                        frame_sum = 0.0;
                        frame_count = 0;
                    }
                }
            }
            Err(SymphoniaError::IoError(err))
                if err.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break;
            }
            Err(err) => return Err(format!("No se pudo leer '{}': {}", path.display(), err)),
        }
    }

    let duration = if sample_rate > 0 {
        mono.len() as f32 / sample_rate as f32
    } else {
        0.0
    };
    Ok((sample_rate, duration, mono))
}

fn build_multilevel_blocks(
    samples: &[f32],
    sample_rate: u32,
) -> Result<Vec<Vec<WaveBlock>>, String> {
    if samples.is_empty() {
        return Ok(vec![vec![WaveBlock {
            min: 0,
            max: 0,
            low: 0,
            mid: 0,
            high: 0,
        }]]);
    }

    let sample_rate_hz = Hertz::from_hz(sample_rate as f32)
        .map_err(|err| format!("Sample rate invalido para filtro: {:?}", err))?;
    let low_cut =
        Hertz::from_hz(220.0).map_err(|err| format!("Frecuencia low invalida: {:?}", err))?;
    let mid_center =
        Hertz::from_hz(1400.0).map_err(|err| format!("Frecuencia mid invalida: {:?}", err))?;
    let high_cut =
        Hertz::from_hz(3800.0).map_err(|err| format!("Frecuencia high invalida: {:?}", err))?;

    let low_coeff =
        Coefficients::<f32>::from_params(Type::LowPass, sample_rate_hz, low_cut, Q_BUTTERWORTH_F32)
            .map_err(|err| format!("No se pudo crear filtro low: {:?}", err))?;
    let mid_coeff = Coefficients::<f32>::from_params(
        Type::BandPass,
        sample_rate_hz,
        mid_center,
        Q_BUTTERWORTH_F32,
    )
    .map_err(|err| format!("No se pudo crear filtro mid: {:?}", err))?;
    let high_coeff = Coefficients::<f32>::from_params(
        Type::HighPass,
        sample_rate_hz,
        high_cut,
        Q_BUTTERWORTH_F32,
    )
    .map_err(|err| format!("No se pudo crear filtro high: {:?}", err))?;

    let mut low_filter = DirectForm1::<f32>::new(low_coeff);
    let mut mid_filter = DirectForm1::<f32>::new(mid_coeff);
    let mut high_filter = DirectForm1::<f32>::new(high_coeff);

    let mut low_band = Vec::with_capacity(samples.len());
    let mut mid_band = Vec::with_capacity(samples.len());
    let mut high_band = Vec::with_capacity(samples.len());

    for sample in samples {
        low_band.push(low_filter.run(*sample));
        mid_band.push(mid_filter.run(*sample));
        high_band.push(high_filter.run(*sample));
    }

    let mut levels = Vec::new();
    let mut block_size = BASE_BLOCK_SIZE as usize;
    for _ in 0..MAX_LEVELS {
        let blocks = build_level_blocks(samples, &low_band, &mid_band, &high_band, block_size);
        let count = blocks.len();
        levels.push(blocks);
        if count <= 2 || block_size as f32 / sample_rate as f32 >= 2.0 {
            break;
        }
        block_size *= 2;
    }

    Ok(levels)
}

fn build_level_blocks(
    samples: &[f32],
    low_band: &[f32],
    mid_band: &[f32],
    high_band: &[f32],
    block_size: usize,
) -> Vec<WaveBlock> {
    samples
        .chunks(block_size)
        .zip(low_band.chunks(block_size))
        .zip(mid_band.chunks(block_size))
        .zip(high_band.chunks(block_size))
        .map(|(((mono, low), mid), high)| {
            let mut min = 1.0_f32;
            let mut max = -1.0_f32;
            let mut low_sum = 0.0_f32;
            let mut mid_sum = 0.0_f32;
            let mut high_sum = 0.0_f32;

            for value in mono {
                min = min.min(*value);
                max = max.max(*value);
            }
            for value in low {
                low_sum += value.abs();
            }
            for value in mid {
                mid_sum += value.abs();
            }
            for value in high {
                high_sum += value.abs();
            }

            let len = mono.len().max(1) as f32;
            let low_v = ((low_sum / len) * 4.5).clamp(0.0, 1.0);
            let mid_v = ((mid_sum / len) * 4.0).clamp(0.0, 1.0);
            let high_v = ((high_sum / len) * 3.6).clamp(0.0, 1.0);

            WaveBlock {
                min: (min.clamp(-1.0, 1.0) * i16::MAX as f32) as i16,
                max: (max.clamp(-1.0, 1.0) * i16::MAX as f32) as i16,
                low: (low_v * 255.0) as u8,
                mid: (mid_v * 255.0) as u8,
                high: (high_v * 255.0) as u8,
            }
        })
        .collect()
}

fn write_wave_cache(
    hash: &str,
    sample_rate: u32,
    duration: f32,
    levels: &[Vec<WaveBlock>],
) -> Result<(), String> {
    let path = cache_wave_path(hash)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|err| format!("No se pudo crear cache '{}': {}", parent.display(), err))?;
    }

    let header_len = 4 + 2 + 4 + 4 + 2 + levels.len() * (4 + 4 + 8);
    let mut cursor = header_len as u64;
    let mut level_meta = Vec::with_capacity(levels.len());

    for (idx, level) in levels.iter().enumerate() {
        let block_size = BASE_BLOCK_SIZE << idx;
        let block_count = level.len() as u32;
        level_meta.push(WaveLevelMeta {
            block_size,
            block_count,
            offset: cursor,
        });
        cursor += level.len() as u64 * BYTES_PER_BLOCK as u64;
    }

    let mut file = File::create(&path)
        .map_err(|err| format!("No se pudo crear wave cache '{}': {}", path.display(), err))?;
    file.write_all(WAVE_MAGIC).map_err(|err| err.to_string())?;
    file.write_all(&WAVE_VERSION.to_le_bytes())
        .map_err(|err| err.to_string())?;
    file.write_all(&sample_rate.to_le_bytes())
        .map_err(|err| err.to_string())?;
    file.write_all(&duration.to_le_bytes())
        .map_err(|err| err.to_string())?;
    file.write_all(&(levels.len() as u16).to_le_bytes())
        .map_err(|err| err.to_string())?;

    for meta in &level_meta {
        file.write_all(&meta.block_size.to_le_bytes())
            .map_err(|err| err.to_string())?;
        file.write_all(&meta.block_count.to_le_bytes())
            .map_err(|err| err.to_string())?;
        file.write_all(&meta.offset.to_le_bytes())
            .map_err(|err| err.to_string())?;
    }

    for level in levels {
        for block in level {
            file.write_all(&block.to_bytes())
                .map_err(|err| err.to_string())?;
        }
    }

    Ok(())
}

fn write_beatgrid_cache(
    hash: &str,
    path: &Path,
    duration: f32,
    mono: &[f32],
    sample_rate: u32,
) -> Result<(), String> {
    let bpm = get_track_tempo(path)? as f32;
    let mut beats = Vec::new();
    let mut downbeats = Vec::new();
    let confidence = if bpm > 0.0 { 0.65 } else { 0.0 };

    if bpm > 0.0 && duration > 0.0 {
        let step = 60.0 / bpm;
        if step > 0.0 {
            let alignment =
                estimate_beat_alignment(mono, sample_rate, bpm).unwrap_or(BeatAlignmentEstimate {
                    phase_seconds: 0.0,
                    first_peak_seconds: None,
                });

            let mut t = alignment.phase_seconds.clamp(0.0, step.max(0.0));
            if let Some(first_peak) = alignment.first_peak_seconds {
                // Start from the first beat candidate that is near the first strong aligned peak.
                let gate = (first_peak - step * 0.08).max(0.0);
                let shift = ((gate - t) / step).ceil().max(0.0);
                t += shift * step;
            }

            while t <= duration {
                beats.push(t);
                t += step;
            }

            downbeats = beats
                .iter()
                .enumerate()
                .filter_map(|(index, beat)| if index % 4 == 0 { Some(*beat) } else { None })
                .collect();
        }
    }

    let grid = BeatGrid {
        version: BEATGRID_VERSION,
        bpm,
        beats,
        downbeats,
        confidence,
    };

    let bytes = bincode::serialize(&grid)
        .map_err(|err| format!("No se pudo serializar beatgrid: {}", err))?;
    let grid_path = cache_grid_path(hash)?;
    if let Some(parent) = grid_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|err| format!("No se pudo crear cache '{}': {}", parent.display(), err))?;
    }
    std::fs::write(&grid_path, bytes).map_err(|err| {
        format!(
            "No se pudo guardar beatgrid '{}': {}",
            grid_path.display(),
            err
        )
    })?;
    Ok(())
}

fn estimate_beat_alignment(
    mono: &[f32],
    sample_rate: u32,
    bpm: f32,
) -> Option<BeatAlignmentEstimate> {
    if mono.is_empty() || sample_rate == 0 || bpm <= 0.0 {
        return None;
    }

    // Lightweight onset envelope at 200 Hz to find where the beat cycle actually starts.
    const ENVELOPE_HZ: f32 = 200.0;
    let hop = ((sample_rate as f32 / ENVELOPE_HZ).round() as usize).max(1);
    let mut envelope = Vec::with_capacity(mono.len() / hop + 1);
    for chunk in mono.chunks(hop) {
        let sum: f32 = chunk.iter().map(|v| v.abs()).sum();
        envelope.push(sum / chunk.len() as f32);
    }
    if envelope.len() < 16 {
        return Some(BeatAlignmentEstimate {
            phase_seconds: 0.0,
            first_peak_seconds: None,
        });
    }

    let mut novelty = Vec::with_capacity(envelope.len().saturating_sub(1));
    for i in 1..envelope.len() {
        novelty.push((envelope[i] - envelope[i - 1]).max(0.0));
    }
    if novelty.is_empty() {
        return Some(BeatAlignmentEstimate {
            phase_seconds: 0.0,
            first_peak_seconds: None,
        });
    }

    let mean = novelty.iter().sum::<f32>() / novelty.len() as f32;
    let var = novelty
        .iter()
        .map(|v| {
            let d = *v - mean;
            d * d
        })
        .sum::<f32>()
        / novelty.len() as f32;
    let std = var.sqrt().max(1e-6);
    for v in &mut novelty {
        *v = ((*v - mean) / std).max(0.0);
    }

    let beat_frames = (60.0 / bpm * ENVELOPE_HZ).max(1.0);
    let phase_bins = beat_frames.round().clamp(16.0, 256.0) as usize;
    let mut phase_hist = vec![0.0_f32; phase_bins];
    let mut peak_candidates: Vec<PeakCandidate> = Vec::new();

    // Peak picking with refractory period to avoid overcounting subdivisions.
    let threshold = 0.8_f32;
    let min_peak_gap = (beat_frames * 0.45).max(1.0) as usize;
    let mut last_peak = 0usize.wrapping_sub(min_peak_gap);

    for i in 1..novelty.len().saturating_sub(1) {
        let current = novelty[i];
        if current < threshold {
            continue;
        }
        if current < novelty[i - 1] || current < novelty[i + 1] {
            continue;
        }
        if i < last_peak.saturating_add(min_peak_gap) {
            continue;
        }
        last_peak = i;
        let phase = (i as f32 % beat_frames) / beat_frames;
        let bin = ((phase * phase_bins as f32).round() as usize) % phase_bins;
        peak_candidates.push(PeakCandidate {
            index: i,
            score: current,
            bin,
        });
        phase_hist[bin] += current;
    }

    if phase_hist.iter().all(|v| *v <= 0.0) {
        return Some(BeatAlignmentEstimate {
            phase_seconds: 0.0,
            first_peak_seconds: None,
        });
    }

    // Circular smoothing to stabilize phase.
    let mut smooth = vec![0.0_f32; phase_bins];
    for i in 0..phase_bins {
        let a = phase_hist[(i + phase_bins - 1) % phase_bins];
        let b = phase_hist[i];
        let c = phase_hist[(i + 1) % phase_bins];
        smooth[i] = a * 0.25 + b * 0.5 + c * 0.25;
    }

    let mut best_bin = 0usize;
    let mut best_score = f32::MIN;
    for (i, v) in smooth.iter().enumerate() {
        if *v > best_score {
            best_score = *v;
            best_bin = i;
        }
    }

    let phase_seconds = (best_bin as f32 / phase_bins as f32) * (60.0 / bpm);

    let first_peak_seconds = if peak_candidates.is_empty() {
        None
    } else {
        let bin_tolerance = ((phase_bins as f32 * 0.06).round() as usize).max(1);
        let phase_distance = |a: usize, b: usize| -> usize {
            let direct = a.abs_diff(b);
            direct.min(phase_bins.saturating_sub(direct))
        };

        let aligned: Vec<PeakCandidate> = peak_candidates
            .iter()
            .copied()
            .filter(|candidate| phase_distance(candidate.bin, best_bin) <= bin_tolerance)
            .collect();

        let candidates = if aligned.is_empty() {
            &peak_candidates
        } else {
            &aligned
        };

        let max_peak = candidates
            .iter()
            .fold(0.0_f32, |acc, candidate| acc.max(candidate.score));
        let strong_threshold = (max_peak * 0.6).max(1.1);
        let first_peak_idx = candidates
            .iter()
            .find(|candidate| candidate.score >= strong_threshold)
            .map(|candidate| candidate.index)
            .or_else(|| candidates.first().map(|candidate| candidate.index));

        first_peak_idx.map(|index| index as f32 / ENVELOPE_HZ)
    };

    Some(BeatAlignmentEstimate {
        phase_seconds,
        first_peak_seconds,
    })
}

fn parse_wave_header(bytes: &[u8]) -> Result<WaveCacheMeta, String> {
    if bytes.len() < 16 {
        return Err("Header waveform invalido".to_string());
    }
    if &bytes[0..4] != WAVE_MAGIC {
        return Err("Magic waveform invalido".to_string());
    }

    let version = u16::from_le_bytes([bytes[4], bytes[5]]);
    if version != WAVE_VERSION {
        return Err(format!("Version waveform no soportada: {}", version));
    }

    let sample_rate = u32::from_le_bytes([bytes[6], bytes[7], bytes[8], bytes[9]]);
    let duration = f32::from_le_bytes([bytes[10], bytes[11], bytes[12], bytes[13]]);
    let level_count = u16::from_le_bytes([bytes[14], bytes[15]]) as usize;

    let mut levels = Vec::with_capacity(level_count);
    let mut pos = 16usize;
    for _ in 0..level_count {
        if pos + 16 > bytes.len() {
            return Err("Header waveform truncado".to_string());
        }
        let block_size =
            u32::from_le_bytes([bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]]);
        let block_count = u32::from_le_bytes([
            bytes[pos + 4],
            bytes[pos + 5],
            bytes[pos + 6],
            bytes[pos + 7],
        ]);
        let offset = u64::from_le_bytes([
            bytes[pos + 8],
            bytes[pos + 9],
            bytes[pos + 10],
            bytes[pos + 11],
            bytes[pos + 12],
            bytes[pos + 13],
            bytes[pos + 14],
            bytes[pos + 15],
        ]);
        levels.push(WaveLevelMeta {
            block_size,
            block_count,
            offset,
        });
        pos += 16;
    }

    Ok(WaveCacheMeta {
        sample_rate,
        duration,
        levels,
    })
}

fn read_existing_meta(path: &Path, hash: &str) -> Option<WaveCacheMeta> {
    let wave_path = cache_wave_path(hash).ok()?;
    let grid_path = cache_grid_path(hash).ok()?;
    if !wave_path.exists() || !grid_path.exists() || !path.exists() {
        return None;
    }
    if !is_valid_cached_grid(hash) {
        return None;
    }
    let mut bytes = Vec::new();
    File::open(&wave_path).ok()?.read_to_end(&mut bytes).ok()?;
    parse_wave_header(&bytes).ok()
}

fn is_valid_cached_grid(hash: &str) -> bool {
    let path = match cache_grid_path(hash) {
        Ok(path) => path,
        Err(_) => return false,
    };
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(_) => return false,
    };
    let grid: BeatGrid = match bincode::deserialize(&bytes) {
        Ok(grid) => grid,
        Err(_) => return false,
    };
    grid.version == BEATGRID_VERSION
}

fn cache_dir() -> Result<PathBuf, String> {
    cache_root_dir()
}

fn cache_wave_path(hash: &str) -> Result<PathBuf, String> {
    Ok(cache_dir()?.join(format!("{}.wave", hash)))
}

fn cache_grid_path(hash: &str) -> Result<PathBuf, String> {
    Ok(cache_dir()?.join(format!("{}.grid", hash)))
}

fn track_hash(path: &Path) -> Result<String, String> {
    let metadata = std::fs::metadata(path)
        .map_err(|err| format!("No se pudo leer metadata '{}': {}", path.display(), err))?;
    let size = metadata.len();
    let mtime = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let mut hasher = blake3::Hasher::new();
    hasher.update(path.to_string_lossy().as_bytes());
    hasher.update(&size.to_le_bytes());
    hasher.update(&mtime.to_le_bytes());
    let hash = hasher.finalize().to_hex().to_string();
    Ok(hash)
}
