use crate::dj::cache_path::cache_subdir;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::ErrorKind;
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

const TEMPO_CACHE_VERSION: u8 = 8;
const TEMPO_OVERRIDE_VERSION: u8 = 1;
const TEMPO_CACHE_DIR: &str = "tempo_auto";
const TEMPO_OVERRIDE_DIR: &str = "tempo";
static TEMPO_OVERRIDE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
const MIN_BPM: f64 = 60.0;
const MAX_BPM: f64 = 200.0;
const PREFERRED_MIN_BPM: f64 = 85.0;
const PREFERRED_MAX_BPM: f64 = 175.0;
const ENVELOPE_HZ: f64 = 200.0;
const PEAK_THRESHOLD_FACTOR: f32 = 1.35;

#[cfg(feature = "essentia-tempo")]
mod tempo_essentia;

#[derive(Serialize, Deserialize)]
struct TempoCache {
    v: u8,
    mtime_ms: u64,
    bpm: f64,
}

#[derive(Serialize, Deserialize)]
struct TempoOverride {
    v: u8,
    mtime_ms: u64,
    bpm: f64,
}

pub fn get_track_tempo(path: &Path) -> Result<f64, String> {
    if let Some(override_bpm) = load_override_tempo(path) {
        return Ok(override_bpm);
    }

    get_track_source_tempo(path)
}

pub fn get_track_source_tempo(path: &Path) -> Result<f64, String> {
    if let Some(cached) = load_cached_tempo(path) {
        return Ok(cached);
    }

    let bpm = analyze_tempo(path)?;
    store_tempo_cache(path, bpm);
    Ok(bpm)
}

pub fn set_track_tempo(path: &Path, bpm: f64) -> Result<f64, String> {
    if !bpm.is_finite() || bpm <= 0.0 {
        return Err("El BPM debe ser un numero positivo".to_string());
    }
    store_override_tempo(path, bpm)?;
    Ok(bpm)
}

fn analyze_tempo(path: &Path) -> Result<f64, String> {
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
        .map_err(|err| format!("No se pudo leer el archivo de audio '{}': {}", path.display(), err))?;
    let mut format = probed.format;

    let track = format
        .default_track()
        .ok_or_else(|| "El archivo de audio no tiene pistas validas".to_string())?;
    let track_id = track.id;
    let codec_params = track.codec_params.clone();

    let mut decoder = get_codecs()
        .make(&codec_params, &DecoderOptions::default())
        .map_err(|err| format!("No se pudo crear el decoder de '{}': {}", path.display(), err))?;

    let mut sample_rate = track.codec_params.sample_rate;
    let mut mono_samples = Vec::new();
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
                        mono_samples.push(mono);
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

    let Some(sr) = sample_rate else {
        return Ok(0.0);
    };
    if sr == 0 || mono_samples.len() < sr as usize {
        return Ok(0.0);
    }

    #[cfg(feature = "essentia-tempo")]
    {
        if let Ok(estimate) = tempo_essentia::analyze_tempo_with_essentia(&mono_samples, sr) {
            if estimate.bpm.is_finite()
                && estimate.bpm > 0.0
                && estimate.confidence.unwrap_or(1.0) >= 0.01
            {
                return Ok(estimate.bpm);
            }
        }
    }

    let envelope = build_envelope(&mono_samples, sr);
    if envelope.len() < 32 {
        return Ok(0.0);
    }

    let mut onset = novelty_from_envelope(&envelope);
    if onset.len() < 32 {
        return Ok(0.0);
    }

    normalize_novelty(&mut onset);
    let frame_rate = ENVELOPE_HZ;
    let min_lag = (frame_rate * 60.0 / MAX_BPM).round() as usize;
    let max_lag = (frame_rate * 60.0 / MIN_BPM).round() as usize;

    if min_lag == 0 || max_lag <= min_lag || max_lag >= onset.len() {
        return Ok(0.0);
    }

    let ac_lag = best_lag_from_autocorrelation(&onset, min_lag, max_lag);
    let peak_lag = best_lag_from_peak_intervals(&onset, min_lag, max_lag);
    let lag = select_best_lag(&onset, min_lag, max_lag, ac_lag, peak_lag);

    let Some(lag) = lag else {
        return Ok(0.0);
    };

    let refined_lag = select_lag_with_meter_model(&onset, min_lag, max_lag, lag, ac_lag, peak_lag);
    let refined_lag = resolve_half_double_ambiguity(&onset, min_lag, max_lag, refined_lag);
    let mut bpm = 60.0 * frame_rate / refined_lag;
    while bpm < MIN_BPM {
        bpm *= 2.0;
    }
    while bpm > MAX_BPM {
        bpm /= 2.0;
    }

    Ok(bpm)
}

fn load_cached_tempo(path: &Path) -> Option<f64> {
    let mtime_ms = file_mtime_ms(path)?;
    let cache_path = tempo_cache_file_path(path).ok()?;
    let payload = std::fs::read_to_string(cache_path).ok()?;
    let cache: TempoCache = serde_json::from_str(&payload).ok()?;

    if cache.mtime_ms != mtime_ms {
        return None;
    }
    if cache.v != TEMPO_CACHE_VERSION {
        return None;
    }
    if !cache.bpm.is_finite() || cache.bpm <= 0.0 {
        return None;
    }

    Some(cache.bpm)
}

fn store_tempo_cache(path: &Path, bpm: f64) {
    if !bpm.is_finite() || bpm <= 0.0 {
        return;
    }

    let mtime_ms = match file_mtime_ms(path) {
        Some(value) => value,
        None => return,
    };

    let cache = TempoCache {
        v: TEMPO_CACHE_VERSION,
        mtime_ms,
        bpm,
    };

    let payload = match serde_json::to_string(&cache) {
        Ok(json) => json,
        Err(_) => return,
    };

    let cache_path = match tempo_cache_file_path(path) {
        Ok(path) => path,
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

fn load_override_tempo(path: &Path) -> Option<f64> {
    let lock = TEMPO_OVERRIDE_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().ok()?;

    let mtime_ms = file_mtime_ms(path)?;
    let override_path = override_file_path(path).ok()?;
    let payload = std::fs::read_to_string(override_path).ok()?;
    let override_data: TempoOverride = serde_json::from_str(&payload).ok()?;
    if override_data.v != TEMPO_OVERRIDE_VERSION || override_data.mtime_ms != mtime_ms {
        return None;
    }
    if !override_data.bpm.is_finite() || override_data.bpm <= 0.0 {
        return None;
    }
    Some(override_data.bpm)
}

fn store_override_tempo(path: &Path, bpm: f64) -> Result<(), String> {
    let lock = TEMPO_OVERRIDE_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock
        .lock()
        .map_err(|_| "No se pudo bloquear el override de BPM".to_string())?;

    let mtime_ms = file_mtime_ms(path)
        .ok_or_else(|| format!("No se pudo leer mtime de '{}'", path.display()))?;
    let override_data = TempoOverride {
        v: TEMPO_OVERRIDE_VERSION,
        mtime_ms,
        bpm,
    };
    let payload = serde_json::to_string(&override_data)
        .map_err(|err| format!("No se pudo serializar override BPM: {}", err))?;
    let override_path = override_file_path(path)?;
    if let Some(parent) = override_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|err| format!("No se pudo crear cache de tempo '{}': {}", parent.display(), err))?;
    }
    std::fs::write(&override_path, payload)
        .map_err(|err| format!("No se pudo guardar override BPM '{}': {}", override_path.display(), err))
}

fn override_file_path(path: &Path) -> Result<std::path::PathBuf, String> {
    let key = track_cache_key(path);
    Ok(cache_subdir(TEMPO_OVERRIDE_DIR)?.join(format!("{}.json", key)))
}

fn tempo_cache_file_path(path: &Path) -> Result<PathBuf, String> {
    let key = track_cache_key(path);
    Ok(cache_subdir(TEMPO_CACHE_DIR)?.join(format!("{}.json", key)))
}

fn track_cache_key(path: &Path) -> String {
    let canonical = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    blake3::hash(canonical.to_string_lossy().as_bytes())
        .to_hex()
        .to_string()
}

fn build_envelope(mono_samples: &[f32], sample_rate: u32) -> Vec<f32> {
    let block = ((sample_rate as f64 / ENVELOPE_HZ).round() as usize).max(1);
    mono_samples
        .chunks(block)
        .map(|chunk| {
            let sum_abs: f32 = chunk.iter().map(|s| s.abs()).sum();
            sum_abs / chunk.len() as f32
        })
        .collect()
}

fn novelty_from_envelope(envelope: &[f32]) -> Vec<f32> {
    if envelope.len() < 3 {
        return Vec::new();
    }

    let mut smoothed = Vec::with_capacity(envelope.len());
    for i in 0..envelope.len() {
        let prev = if i > 0 { envelope[i - 1] } else { envelope[i] };
        let next = envelope.get(i + 1).copied().unwrap_or(envelope[i]);
        smoothed.push((prev + envelope[i] + next) / 3.0);
    }

    let mut novelty = Vec::with_capacity(smoothed.len().saturating_sub(1));
    for i in 1..smoothed.len() {
        novelty.push((smoothed[i] - smoothed[i - 1]).max(0.0));
    }
    novelty
}

fn normalize_novelty(novelty: &mut [f32]) {
    if novelty.is_empty() {
        return;
    }

    let mean = novelty.iter().copied().sum::<f32>() / novelty.len() as f32;
    let var = novelty
        .iter()
        .map(|v| {
            let d = *v - mean;
            d * d
        })
        .sum::<f32>()
        / novelty.len() as f32;
    let std = var.sqrt().max(1e-6);

    for value in novelty.iter_mut() {
        *value = ((*value - mean) / std).max(0.0);
    }
}

fn lag_score(onset: &[f32], lag: usize) -> f64 {
    if lag == 0 || lag >= onset.len() {
        return 0.0;
    }

    let mut score = 0.0_f64;
    for i in lag..onset.len() {
        score += (onset[i] as f64) * (onset[i - lag] as f64);
    }

    if lag * 2 < onset.len() {
        let mut harmonic = 0.0_f64;
        let lag2 = lag * 2;
        for i in lag2..onset.len() {
            harmonic += (onset[i] as f64) * (onset[i - lag2] as f64);
        }
        score += harmonic * 0.35;
    }

    score
}

fn best_lag_from_autocorrelation(onset: &[f32], min_lag: usize, max_lag: usize) -> Option<usize> {
    let mut best_lag = None;
    let mut best_score = 0.0_f64;

    for lag in min_lag..=max_lag {
        let score = lag_score(onset, lag);
        if score > best_score {
            best_score = score;
            best_lag = Some(lag);
        }
    }

    if best_score <= f64::EPSILON {
        return None;
    }

    best_lag
}

fn best_lag_from_peak_intervals(onset: &[f32], min_lag: usize, max_lag: usize) -> Option<usize> {
    if onset.len() < 8 || max_lag <= min_lag {
        return None;
    }

    let mean = onset.iter().copied().sum::<f32>() / onset.len() as f32;
    let threshold = mean * PEAK_THRESHOLD_FACTOR;
    let mut peaks = Vec::new();

    for i in 1..(onset.len().saturating_sub(1)) {
        let current = onset[i];
        if current >= threshold && current >= onset[i - 1] && current >= onset[i + 1] {
            peaks.push((i, current));
        }
    }

    if peaks.len() < 4 {
        return None;
    }

    let bins = max_lag - min_lag + 1;
    let mut histogram = vec![0.0_f64; bins];

    for a in 0..peaks.len() {
        let (idx_a, val_a) = peaks[a];
        for b in (a + 1)..(a + 9).min(peaks.len()) {
            let (idx_b, val_b) = peaks[b];
            let delta = idx_b.saturating_sub(idx_a);
            if delta == 0 {
                continue;
            }

            let mut lag = delta as f64;
            while lag > max_lag as f64 {
                lag /= 2.0;
            }
            while lag < min_lag as f64 {
                lag *= 2.0;
            }

            if lag < min_lag as f64 || lag > max_lag as f64 {
                continue;
            }

            let lag_idx = lag.round() as usize;
            if lag_idx < min_lag || lag_idx > max_lag {
                continue;
            }

            let weight = (val_a as f64) * (val_b as f64);
            histogram[lag_idx - min_lag] += weight.max(0.0);
        }
    }

    let mut best = None;
    let mut best_value = 0.0_f64;
    for (i, value) in histogram.iter().enumerate() {
        if *value > best_value {
            best_value = *value;
            best = Some(i + min_lag);
        }
    }

    if best_value <= f64::EPSILON {
        return None;
    }

    best
}

fn select_best_lag(
    onset: &[f32],
    min_lag: usize,
    max_lag: usize,
    ac_lag: Option<usize>,
    peak_lag: Option<usize>,
) -> Option<usize> {
    let mut candidates = Vec::new();
    if let Some(lag) = ac_lag {
        candidates.push(lag);
        let half = (lag as f64 / 2.0).round() as usize;
        if half >= min_lag {
            candidates.push(half);
        }
        let dbl = lag.saturating_mul(2);
        if dbl <= max_lag {
            candidates.push(dbl);
        }
    }
    if let Some(lag) = peak_lag {
        candidates.push(lag);
        let half = (lag as f64 / 2.0).round() as usize;
        if half >= min_lag {
            candidates.push(half);
        }
        let dbl = lag.saturating_mul(2);
        if dbl <= max_lag {
            candidates.push(dbl);
        }
    }

    candidates.sort_unstable();
    candidates.dedup();

    let mut best_lag = None;
    let mut best_score = 0.0_f64;
    for lag in candidates {
        if lag < min_lag || lag > max_lag {
            continue;
        }
        let score = lag_score(onset, lag);
        if score > best_score {
            best_score = score;
            best_lag = Some(lag);
        }
    }

    best_lag
}

fn refine_lag_quadratic(onset: &[f32], lag: usize) -> f64 {
    if lag <= 1 || lag + 1 >= onset.len() {
        return lag as f64;
    }

    let y1 = lag_score(onset, lag - 1);
    let y2 = lag_score(onset, lag);
    let y3 = lag_score(onset, lag + 1);
    let denom = y1 - 2.0 * y2 + y3;

    if denom.abs() <= f64::EPSILON {
        return lag as f64;
    }

    let offset = 0.5 * (y1 - y3) / denom;
    (lag as f64 + offset).max(1.0)
}

fn select_lag_with_meter_model(
    onset: &[f32],
    min_lag: usize,
    max_lag: usize,
    base_lag: usize,
    ac_lag: Option<usize>,
    peak_lag: Option<usize>,
) -> f64 {
    let mut candidate_lags = Vec::new();
    candidate_lags.push(base_lag);

    if let Some(lag) = ac_lag {
        candidate_lags.push(lag);
    }
    if let Some(lag) = peak_lag {
        candidate_lags.push(lag);
    }

    let seed = candidate_lags.clone();
    for lag in seed {
        add_related_lags(&mut candidate_lags, min_lag, max_lag, lag);
    }

    candidate_lags.sort_unstable();
    candidate_lags.dedup();

    let mut scored = Vec::new();
    for lag in candidate_lags {
        if lag < min_lag || lag > max_lag {
            continue;
        }
        let ac = lag_score(onset, lag);
        if ac <= f64::EPSILON {
            continue;
        }
        let refined = refine_lag_quadratic(onset, lag).clamp(min_lag as f64, max_lag as f64);
        let meter = meter_alignment_score(onset, refined);
        scored.push((refined, ac, meter));
    }

    if scored.is_empty() {
        return refine_lag_quadratic(onset, base_lag).clamp(min_lag as f64, max_lag as f64);
    }

    let max_ac = scored
        .iter()
        .map(|(_, ac, _)| *ac)
        .fold(f64::EPSILON, f64::max);
    let max_meter = scored
        .iter()
        .map(|(_, _, meter)| *meter)
        .fold(f64::EPSILON, f64::max);

    let mut best = scored[0].0;
    let mut best_score = f64::MIN;

    for (lag, ac, meter) in scored {
        let ac_norm = ac / max_ac;
        let meter_norm = if max_meter > f64::EPSILON {
            meter / max_meter
        } else {
            0.0
        };
        let combined = ac_norm * 0.7 + meter_norm * 0.3;
        if combined > best_score {
            best_score = combined;
            best = lag;
        }
    }

    best
}

fn add_related_lags(candidates: &mut Vec<usize>, min_lag: usize, max_lag: usize, lag: usize) {
    if lag == 0 {
        return;
    }

    let half = (lag as f64 / 2.0).round() as usize;
    let double = lag.saturating_mul(2);
    let two_thirds = (lag as f64 * (2.0 / 3.0)).round() as usize;
    let three_halves = (lag as f64 * 1.5).round() as usize;

    if half >= min_lag && half <= max_lag {
        candidates.push(half);
    }
    if double >= min_lag && double <= max_lag {
        candidates.push(double);
    }
    if two_thirds >= min_lag && two_thirds <= max_lag {
        candidates.push(two_thirds);
    }
    if three_halves >= min_lag && three_halves <= max_lag {
        candidates.push(three_halves);
    }
}

fn meter_alignment_score(onset: &[f32], period: f64) -> f64 {
    if onset.is_empty() || period < 2.0 {
        return 0.0;
    }

    let phase_steps = (period.round() as usize).clamp(2, 64);
    let mut best = 0.0_f64;

    for phase in 0..phase_steps {
        let mut on_sum = 0.0_f64;
        let mut on_count = 0usize;
        let mut off_sum = 0.0_f64;
        let mut off_count = 0usize;

        let mut t = phase as f64;
        while t < onset.len() as f64 {
            let idx = t.round() as usize;
            if idx < onset.len() {
                on_sum += onset[idx] as f64;
                on_count += 1;
            }

            let off_t = t + period * 0.5;
            let off_idx = off_t.round() as usize;
            if off_idx < onset.len() {
                off_sum += onset[off_idx] as f64;
                off_count += 1;
            }

            t += period;
        }

        if on_count == 0 {
            continue;
        }

        let on_avg = on_sum / on_count as f64;
        let off_avg = if off_count > 0 {
            off_sum / off_count as f64
        } else {
            0.0
        };

        let score = (on_avg - off_avg * 0.7).max(0.0);
        if score > best {
            best = score;
        }
    }

    best
}

fn resolve_half_double_ambiguity(
    onset: &[f32],
    min_lag: usize,
    max_lag: usize,
    lag: f64,
) -> f64 {
    #[derive(Clone, Copy)]
    struct Candidate {
        lag: f64,
        ac: f64,
        meter: f64,
        bpm: f64,
    }

    let mut raw_candidates = Vec::new();
    for scale in [1.0_f64, 0.5, 2.0, 2.0 / 3.0, 1.5] {
        let candidate = lag * scale;
        if candidate >= min_lag as f64 && candidate <= max_lag as f64 {
            raw_candidates.push(candidate);
        }
    }
    raw_candidates.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    raw_candidates.dedup_by(|a, b| (*a - *b).abs() < 0.01);

    let base_score = lag_score(onset, lag.round() as usize).max(f64::EPSILON);
    let base_bpm = 60.0 * ENVELOPE_HZ / lag;
    let half_lag = lag / 2.0;
    let two_thirds_lag = lag * (2.0 / 3.0);
    let mut analyzed = Vec::new();

    for candidate in raw_candidates {
        let lag_int = candidate.round() as usize;
        if lag_int < min_lag || lag_int > max_lag {
            continue;
        }
        let ac_score = lag_score(onset, lag_int);
        if ac_score <= f64::EPSILON {
            continue;
        }

        analyzed.push(Candidate {
            lag: candidate,
            ac: ac_score,
            meter: meter_alignment_score(onset, candidate),
            bpm: 60.0 * ENVELOPE_HZ / candidate,
        });
    }

    // Aggressive anti-slow-meter rule:
    // if detected BPM is low, prefer faster metric levels (x2 or x1.5) when competitive.
    if base_bpm < 95.0 {
        let base = analyzed.iter().find(|c| (c.lag - lag).abs() < 0.01).copied();
        let x2 = analyzed
            .iter()
            .find(|c| (c.lag - half_lag).abs() < 0.01)
            .copied();
        let x15 = analyzed
            .iter()
            .find(|c| (c.lag - two_thirds_lag).abs() < 0.01)
            .copied();

        if let (Some(base), Some(candidate)) = (base, x2.or(x15)) {
            if candidate.bpm >= 105.0
                && candidate.bpm <= MAX_BPM
                && candidate.ac >= base.ac * 0.5
                && candidate.meter >= base.meter * 0.6
            {
                return candidate.lag;
            }
        }
    }

    let mut best_lag = lag;
    let mut best_total = f64::MIN;

    for candidate in analyzed {
        let quality = (candidate.ac / base_score).clamp(0.0, 1.3);
        let plausibility = bpm_plausibility_score(candidate.bpm);
        let total = quality * 0.75 + plausibility * 0.25;

        if total > best_total {
            best_total = total;
            best_lag = candidate.lag;
        }
    }

    best_lag
}

fn bpm_plausibility_score(bpm: f64) -> f64 {
    if (PREFERRED_MIN_BPM..=PREFERRED_MAX_BPM).contains(&bpm) {
        return 1.0;
    }

    if bpm < PREFERRED_MIN_BPM {
        let distance = (PREFERRED_MIN_BPM - bpm).min(40.0);
        return (1.0 - distance / 60.0).max(0.55);
    }

    let distance = (bpm - PREFERRED_MAX_BPM).min(40.0);
    let mut score = (1.0 - distance / 60.0).max(0.55);

    if (110.0..=140.0).contains(&bpm) {
        score += 0.08;
    }

    score.min(1.08)
}
