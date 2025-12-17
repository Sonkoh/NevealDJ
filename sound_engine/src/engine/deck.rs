use biquad::{Biquad, Coefficients, DirectForm1, ToHertz, Type as BiquadType};
use rodio::{Decoder, OutputStreamHandle, Sink, Source};
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

// Representa una “bandeja” (Deck A, Deck B, etc.)
pub struct Deck {
    id: u8,
    volume: f32,
    pitch_percent: f32,
    pitch_muted: bool,
    eq_low_db: f32,
    eq_mid_db: f32,
    eq_high_db: f32,
    is_playing: bool,
    position_seconds: f32,
    playback_started_at: Option<Instant>,
    loaded_track: Option<String>,
    track_path: Option<PathBuf>,
    sink: Option<Sink>,
    output_handle: OutputStreamHandle,
    eq_shared: Option<Arc<EqShared>>,
    meter_shared: Arc<MeterShared>,
    volume_shared: Arc<VolumeShared>,
}

impl Deck {
    pub fn new(id: u8, output_handle: OutputStreamHandle) -> Self {
        Deck {
            id,
            volume: 1.0,
            pitch_percent: 0.0,
            pitch_muted: false,
            eq_low_db: 0.0,
            eq_mid_db: 0.0,
            eq_high_db: 0.0,
            is_playing: false,
            position_seconds: 0.0,
            playback_started_at: None,
            loaded_track: None,
            track_path: None,
            sink: None,
            output_handle,
            eq_shared: None,
            meter_shared: Arc::new(MeterShared::new()),
            volume_shared: Arc::new(VolumeShared::new(1.0)),
        }
    }

    pub fn id(&self) -> u8 {
        self.id
    }

    pub fn volume(&self) -> f32 {
        self.volume
    }

    pub fn pitch_percent(&self) -> f32 {
        self.pitch_percent
    }

    pub fn eq_low_db(&self) -> f32 {
        self.eq_low_db
    }

    pub fn eq_mid_db(&self) -> f32 {
        self.eq_mid_db
    }

    pub fn eq_high_db(&self) -> f32 {
        self.eq_high_db
    }

    pub fn meter_levels(&self) -> (f32, f32) {
        self.meter_shared.snapshot()
    }

    pub fn is_playing(&self) -> bool {
        self.is_playing
    }

    pub fn loaded_track(&self) -> Option<&String> {
        self.loaded_track.as_ref()
    }

    pub fn position_seconds(&self) -> f32 {
        if let (true, Some(started_at)) = (
            self.is_playing && !self.pitch_muted,
            self.playback_started_at,
        ) {
            let elapsed = started_at.elapsed().as_secs_f32();
            return self.position_seconds + elapsed * self.current_speed();
        }
        self.position_seconds
    }

    pub fn load_track(&mut self, track_path: &Path) -> Result<(), String> {
        let file = File::open(track_path).map_err(|err| err.to_string())?;
        let source = Decoder::new(BufReader::new(file))
            .map_err(|err| err.to_string())?
            .convert_samples::<f32>();
        let filtered = self.apply_eq_chain(source);
        let sink = Sink::try_new(&self.output_handle)
            .map_err(|err| format!("Audio sink error: {}", err))?;

        sink.append(filtered);
        sink.pause();
        sink.set_speed(Self::pitch_to_speed(self.pitch_percent));
        self.apply_volume_to_sink(&sink);

        self.position_seconds = 0.0;
        self.playback_started_at = None;
        self.sink = Some(sink);
        self.track_path = Some(track_path.to_path_buf());
        self.loaded_track = track_path
            .file_name()
            .map(|name| name.to_string_lossy().to_string());
        self.is_playing = false;
        Ok(())
    }

    pub fn clear_track(&mut self) {
        if let Some(sink) = &self.sink {
            sink.stop();
        }
        self.sink = None;
        self.track_path = None;
        self.loaded_track = None;
        self.is_playing = false;
        self.position_seconds = 0.0;
        self.playback_started_at = None;
    }

    pub fn toggle_playback(&mut self) {
        self.sync_position_with_clock();
        if let Some(sink) = self.sink.as_ref() {
            if self.is_playing {
                sink.pause();
                self.is_playing = false;
                self.playback_started_at = None;
            } else {
                self.is_playing = true;
                if !self.pitch_muted {
                    self.playback_started_at = Some(Instant::now());
                }
                if !self.pitch_muted {
                    sink.play();
                }
            }
        }
    }

    pub fn set_position_seconds(&mut self, seconds: f32) -> Result<(), String> {
        let path = match self.track_path.as_ref() {
            Some(p) => p.clone(),
            None => return Err("No track loaded".into()),
        };

        let target_seconds = seconds.max(0.0);
        self.position_seconds = target_seconds;
        self.playback_started_at = if self.is_playing && !self.pitch_muted {
            Some(Instant::now())
        } else {
            None
        };

        let was_playing = self.is_playing && !self.pitch_muted;
        self.rebuild_sink_at_position(&path, target_seconds)?;
        if was_playing {
            if let Some(sink) = &self.sink {
                sink.play();
                self.is_playing = true;
                self.playback_started_at = Some(Instant::now());
            }
        } else {
            self.is_playing = false;
            if let Some(sink) = &self.sink {
                sink.pause();
            }
            self.playback_started_at = None;
        }
        Ok(())
    }

    pub fn set_volume(&mut self, volume: f32) {
        let clamped = volume.clamp(0.0, 1.0);
        self.volume = clamped;
        self.update_shared_volume();
        if let Some(sink) = self.sink.as_ref() {
            if !self.pitch_muted {
                sink.set_volume(clamped);
            }
        }
    }

    pub fn set_pitch_percent(&mut self, percent: f32) {
        self.sync_position_with_clock();
        let clamped = percent.clamp(-99.99, 100.0);
        self.pitch_percent = clamped;
        if let Some(sink) = self.sink.as_ref() {
            if clamped <= Self::PITCH_STOP_THRESHOLD {
                self.pitch_muted = true;
                sink.pause();
                sink.set_speed(Self::MIN_PLAYBACK_SPEED);
                sink.set_volume(0.0);
                self.update_shared_volume();
                self.playback_started_at = None;
            } else {
                sink.set_speed(Self::pitch_to_speed(clamped));
                self.update_shared_volume();
                if self.is_playing {
                    sink.play();
                    self.playback_started_at = Some(Instant::now());
                }
                if self.pitch_muted {
                    println!("Leaving from pitch muted state");
                }
                self.pitch_muted = false;
                sink.set_volume(self.volume);

            }
        }
    }

    fn pitch_to_speed(percent: f32) -> f32 {
        (1.0 + percent / 100.0).max(Self::MIN_PLAYBACK_SPEED)
    }

    fn current_speed(&self) -> f32 {
        if self.pitch_muted {
            0.0
        } else {
            Self::pitch_to_speed(self.pitch_percent)
        }
    }

    fn sync_position_with_clock(&mut self) {
        if let (true, Some(started_at)) = (
            self.is_playing && !self.pitch_muted,
            self.playback_started_at.take(),
        ) {
            let elapsed = started_at.elapsed().as_secs_f32();
            self.position_seconds += elapsed * self.current_speed();
            self.playback_started_at = Some(Instant::now());
        } else if self.is_playing && !self.pitch_muted {
            self.playback_started_at = Some(Instant::now());
        }
    }

    fn rebuild_sink_at_position(&mut self, track_path: &Path, seconds: f32) -> Result<(), String> {
        if let Some(sink) = &self.sink {
            sink.stop();
        }

        let file = File::open(track_path).map_err(|err| err.to_string())?;
        let source = Decoder::new(BufReader::new(file))
            .map_err(|err| err.to_string())?
            .convert_samples::<f32>();
        let skipped = source.skip_duration(Duration::from_secs_f32(seconds.max(0.0)));

        let filtered = self.apply_eq_chain(skipped);
        let sink = Sink::try_new(&self.output_handle)
            .map_err(|err| format!("Audio sink error: {}", err))?;

        if self.pitch_percent <= Self::PITCH_STOP_THRESHOLD {
            self.pitch_muted = true;
            sink.append(filtered.speed(Self::MIN_PLAYBACK_SPEED));
            sink.set_volume(0.0);
            self.update_shared_volume();
        } else {
            self.pitch_muted = false;
            sink.append(filtered.speed(Self::pitch_to_speed(self.pitch_percent)));
            sink.set_volume(self.volume);
            self.update_shared_volume();
        }

        if self.is_playing && !self.pitch_muted {
            sink.play();
        } else {
            sink.pause();
        }

        self.sink = Some(sink);
        Ok(())
    }

    fn apply_volume_to_sink(&self, sink: &Sink) {
        if self.pitch_muted {
            sink.set_volume(0.0);
        } else {
            sink.set_volume(self.volume);
        }
    }
}

impl Deck {
    const PITCH_STOP_THRESHOLD: f32 = -99.99;
    // Mantener el resampler lejos de 0 Hz para evitar pánicos en rodio
    const MIN_PLAYBACK_SPEED: f32 = 0.01;

    fn design_low_shelf(sample_rate: f32, gain_db: f32) -> Coefficients<f32> {
        Coefficients::<f32>::from_params(
            BiquadType::LowShelf(gain_db),
            sample_rate.hz(),
            200.0.hz(),
            0.707,
        )
        .unwrap_or_else(|_| {
            Coefficients::<f32>::from_params(
                BiquadType::LowPass,
                sample_rate.hz(),
                200.0.hz(),
                0.707,
            )
            .unwrap()
        })
    }

    fn design_mid_peak(sample_rate: f32, gain_db: f32) -> Coefficients<f32> {
        Coefficients::<f32>::from_params(
            BiquadType::PeakingEQ(gain_db),
            sample_rate.hz(),
            1000.0.hz(),
            0.7,
        )
        .unwrap_or_else(|_| {
            Coefficients::<f32>::from_params(
                BiquadType::BandPass,
                sample_rate.hz(),
                1000.0.hz(),
                0.7,
            )
            .unwrap()
        })
    }

    fn design_high_shelf(sample_rate: f32, gain_db: f32) -> Coefficients<f32> {
        Coefficients::<f32>::from_params(
            BiquadType::HighShelf(gain_db),
            sample_rate.hz(),
            8000.0.hz(),
            0.707,
        )
        .unwrap_or_else(|_| {
            Coefficients::<f32>::from_params(
                BiquadType::HighPass,
                sample_rate.hz(),
                8000.0.hz(),
                0.707,
            )
            .unwrap()
        })
    }

    fn apply_eq_chain<S>(&mut self, source: S) -> MeterSource<EqSource<S>>
    where
        S: Source<Item = f32> + Send + 'static,
    {
        let sample_rate = source.sample_rate();
        let shared = if let Some(shared) = &self.eq_shared {
            shared.update_sample_rate(sample_rate);
            shared.update(self.eq_low_db, self.eq_mid_db, self.eq_high_db);
            shared.clone()
        } else {
            let created = Arc::new(EqShared::new(
                sample_rate,
                self.eq_low_db,
                self.eq_mid_db,
                self.eq_high_db,
            ));
            self.eq_shared = Some(created.clone());
            created
        };

        let coeffs = shared.snapshot();
        let eq = EqSource::new(source, coeffs, shared);
        MeterSource::new(eq, self.meter_shared.clone(), self.volume_shared.clone())
    }

    pub fn set_eq(&mut self, low_db: f32, mid_db: f32, high_db: f32) {
        self.eq_low_db = low_db.clamp(-15.0, 15.0);
        self.eq_mid_db = mid_db.clamp(-15.0, 15.0);
        self.eq_high_db = high_db.clamp(-15.0, 15.0);
        if let Some(shared) = &self.eq_shared {
            shared.update(self.eq_low_db, self.eq_mid_db, self.eq_high_db);
        }
    }

    fn update_shared_volume(&self) {
        let gain = if self.pitch_muted { 0.0 } else { self.volume };
        self.volume_shared.store(gain);
    }
}

#[derive(Copy, Clone)]
struct EqCoefficients {
    low: Coefficients<f32>,
    mid: Coefficients<f32>,
    high: Coefficients<f32>,
}

impl EqCoefficients {
    fn build(sample_rate: f32, low_db: f32, mid_db: f32, high_db: f32) -> Self {
        EqCoefficients {
            low: Deck::design_low_shelf(sample_rate, low_db),
            mid: Deck::design_mid_peak(sample_rate, mid_db),
            high: Deck::design_high_shelf(sample_rate, high_db),
        }
    }

    fn lerp(&self, target: &EqCoefficients, t: f32) -> Self {
        let mix = |a: f32, b: f32| a + (b - a) * t;
        let lerp_coeffs = |c1: &Coefficients<f32>, c2: &Coefficients<f32>| Coefficients::<f32> {
            a1: mix(c1.a1, c2.a1),
            a2: mix(c1.a2, c2.a2),
            b0: mix(c1.b0, c2.b0),
            b1: mix(c1.b1, c2.b1),
            b2: mix(c1.b2, c2.b2),
        };

        EqCoefficients {
            low: lerp_coeffs(&self.low, &target.low),
            mid: lerp_coeffs(&self.mid, &target.mid),
            high: lerp_coeffs(&self.high, &target.high),
        }
    }
}

struct EqShared {
    version: AtomicU64,
    sample_rate: AtomicU32,
    coeffs: Mutex<EqCoefficients>,
}

impl EqShared {
    fn new(sample_rate: u32, low_db: f32, mid_db: f32, high_db: f32) -> Self {
        let coeffs = EqCoefficients::build(sample_rate as f32, low_db, mid_db, high_db);
        Self {
            version: AtomicU64::new(1),
            sample_rate: AtomicU32::new(sample_rate),
            coeffs: Mutex::new(coeffs),
        }
    }

    fn update_sample_rate(&self, sample_rate: u32) {
        self.sample_rate
            .store(sample_rate.max(1), Ordering::Relaxed);
    }

    fn update(&self, low_db: f32, mid_db: f32, high_db: f32) {
        let sr = self.sample_rate.load(Ordering::Relaxed).max(1) as f32;
        let mut guard = self.coeffs.lock().expect("EqShared poisoned");
        *guard = EqCoefficients::build(sr, low_db, mid_db, high_db);
        self.version.fetch_add(1, Ordering::Relaxed);
    }

    fn snapshot(&self) -> EqCoefficients {
        *self.coeffs.lock().expect("EqShared poisoned")
    }

    fn version(&self) -> u64 {
        self.version.load(Ordering::Relaxed)
    }
}

// Wrapper to apply three biquad filters while preserving Source semantics
struct EqSource<S>
where
    S: Source<Item = f32>,
{
    inner: S,
    low: DirectForm1<f32>,
    mid: DirectForm1<f32>,
    high: DirectForm1<f32>,
    shared: Arc<EqShared>,
    last_version: u64,
    current_coeffs: EqCoefficients,
    ramp_target: Option<EqCoefficients>,
    ramp_steps_remaining: u32,
    ramp_total_steps: u32,
}

struct MeterShared {
    peak_bits: AtomicU32,
    rms_bits: AtomicU32,
}

impl MeterShared {
    fn new() -> Self {
        Self {
            peak_bits: AtomicU32::new(0),
            rms_bits: AtomicU32::new(0),
        }
    }

    fn update(&self, peak: f32, rms: f32) {
        self.peak_bits.store(peak.to_bits(), Ordering::Relaxed);
        self.rms_bits.store(rms.to_bits(), Ordering::Relaxed);
    }

    fn snapshot(&self) -> (f32, f32) {
        (
            f32::from_bits(self.peak_bits.load(Ordering::Relaxed)),
            f32::from_bits(self.rms_bits.load(Ordering::Relaxed)),
        )
    }
}

struct VolumeShared {
    bits: AtomicU32,
}

impl VolumeShared {
    fn new(initial: f32) -> Self {
        Self {
            bits: AtomicU32::new(initial.to_bits()),
        }
    }

    fn store(&self, value: f32) {
        self.bits.store(value.to_bits(), Ordering::Relaxed);
    }

    fn load(&self) -> f32 {
        f32::from_bits(self.bits.load(Ordering::Relaxed))
    }
}

struct MeterSource<S>
where
    S: Source<Item = f32>,
{
    inner: S,
    shared: Arc<MeterShared>,
    volume: Arc<VolumeShared>,
    sum_sq: f64,
    count: u32,
    peak: f32,
}

impl<S> MeterSource<S>
where
    S: Source<Item = f32>,
{
    fn new(inner: S, shared: Arc<MeterShared>, volume: Arc<VolumeShared>) -> Self {
        Self {
            inner,
            shared,
            volume,
            sum_sq: 0.0,
            count: 0,
            peak: 0.0,
        }
    }

    fn flush(&mut self) {
        if self.count == 0 {
            return;
        }
        let rms = (self.sum_sq / self.count as f64).sqrt() as f32;
        let peak = self.peak;
        self.shared.update(peak, rms);
        self.sum_sq = 0.0;
        self.count = 0;
        // decay peak slightly so it falls when silence
        self.peak *= 0.9;
    }
}

impl<S> Iterator for MeterSource<S>
where
    S: Source<Item = f32>,
{
    type Item = f32;

    fn next(&mut self) -> Option<Self::Item> {
        self.inner.next().map(|sample| {
            let v = sample * self.volume.load();
            let abs = v.abs().min(1.0);
            if abs > self.peak {
                self.peak = abs;
            }
            self.sum_sq += (abs as f64) * (abs as f64);
            self.count += 1;
            if self.count >= 1024 {
                self.flush();
            }
            v
        })
    }
}

impl<S> Drop for MeterSource<S>
where
    S: Source<Item = f32>,
{
    fn drop(&mut self) {
        self.flush();
    }
}

impl<S> Source for MeterSource<S>
where
    S: Source<Item = f32>,
{
    fn current_frame_len(&self) -> Option<usize> {
        self.inner.current_frame_len()
    }

    fn channels(&self) -> u16 {
        self.inner.channels()
    }

    fn sample_rate(&self) -> u32 {
        self.inner.sample_rate()
    }

    fn total_duration(&self) -> Option<Duration> {
        self.inner.total_duration()
    }
}

impl<S> EqSource<S>
where
    S: Source<Item = f32>,
{
    fn new(inner: S, coeffs: EqCoefficients, shared: Arc<EqShared>) -> Self {
        let last_version = shared.version();
        Self {
            inner,
            low: DirectForm1::<f32>::new(coeffs.low),
            mid: DirectForm1::<f32>::new(coeffs.mid),
            high: DirectForm1::<f32>::new(coeffs.high),
            shared,
            last_version,
            current_coeffs: coeffs,
            ramp_target: None,
            ramp_steps_remaining: 0,
            ramp_total_steps: 0,
        }
    }
}

impl<S> Iterator for EqSource<S>
where
    S: Source<Item = f32>,
{
    type Item = f32;

    fn next(&mut self) -> Option<Self::Item> {
        let current_version = self.shared.version();
        if current_version != self.last_version {
            let coeffs = self.shared.snapshot();
            self.ramp_target = Some(coeffs);
            let ramp = (self.inner.sample_rate() / 40).max(1); // ~25 ms ramp
            self.ramp_total_steps = ramp;
            self.ramp_steps_remaining = ramp;
            self.last_version = current_version;
        }

        if self.ramp_steps_remaining > 0 {
            if let Some(target) = self.ramp_target {
                let done = self.ramp_total_steps - self.ramp_steps_remaining;
                let t = (done as f32) / (self.ramp_total_steps as f32);
                let blended = self.current_coeffs.lerp(&target, t);
                self.low.update_coefficients(blended.low);
                self.mid.update_coefficients(blended.mid);
                self.high.update_coefficients(blended.high);
                self.ramp_steps_remaining -= 1;
                if self.ramp_steps_remaining == 0 {
                    self.current_coeffs = target;
                    self.ramp_target = None;
                    self.low.reset_state();
                    self.mid.reset_state();
                    self.high.reset_state();
                }
            } else {
                self.ramp_steps_remaining = 0;
            }
        }

        self.inner.next().map(|sample| {
            let l = self.low.run(sample);
            let m = self.mid.run(l);
            self.high.run(m)
        })
    }
}

impl<S> Source for EqSource<S>
where
    S: Source<Item = f32>,
{
    fn current_frame_len(&self) -> Option<usize> {
        self.inner.current_frame_len()
    }

    fn channels(&self) -> u16 {
        self.inner.channels()
    }

    fn sample_rate(&self) -> u32 {
        self.inner.sample_rate()
    }

    fn total_duration(&self) -> Option<Duration> {
        self.inner.total_duration()
    }
}
