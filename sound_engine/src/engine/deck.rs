use rodio::{Decoder, OutputStreamHandle, Sink, Source};
use biquad::{Biquad, DirectForm2Transposed, Coefficients, Type as BiquadType, ToHertz};
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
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

    pub fn is_playing(&self) -> bool {
        self.is_playing
    }

    pub fn loaded_track(&self) -> Option<&String> {
        self.loaded_track.as_ref()
    }

    pub fn position_seconds(&self) -> f32 {
        if let (true, Some(started_at)) = (self.is_playing && !self.pitch_muted, self.playback_started_at) {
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
        let sink = Sink::try_new(&self.output_handle).map_err(|err| format!("Audio sink error: {}", err))?;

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
        if let Some(sink) = self.sink.as_ref() {
            if !self.pitch_muted {
                sink.set_volume(clamped);
            }
        }
    }

    pub fn set_pitch_percent(&mut self, percent: f32) {
        self.sync_position_with_clock();
        let clamped = percent.clamp(-100.0, 100.0);
        self.pitch_percent = clamped;
        if let Some(sink) = self.sink.as_ref() {
            if clamped <= Self::PITCH_STOP_THRESHOLD {
                if !self.pitch_muted {
                    self.pitch_muted = true;
                }
                sink.pause();
                sink.set_speed(Self::MIN_PLAYBACK_SPEED);
                sink.set_volume(0.0);
                self.playback_started_at = None;
            } else {
                self.pitch_muted = false;
                sink.set_speed(Self::pitch_to_speed(clamped));
                sink.set_volume(self.volume);
                if self.is_playing {
                    sink.play();
                    self.playback_started_at = Some(Instant::now());
                }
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
        if let (true, Some(started_at)) = (self.is_playing && !self.pitch_muted, self.playback_started_at.take()) {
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
        } else {
            self.pitch_muted = false;
            sink.append(filtered.speed(Self::pitch_to_speed(self.pitch_percent)));
            sink.set_volume(self.volume);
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
    const PITCH_STOP_THRESHOLD: f32 = -99.0;
    const MIN_PLAYBACK_SPEED: f32 = 0.0001;

    fn design_low_shelf(sample_rate: f32, gain_db: f32) -> Coefficients<f32> {
        Coefficients::<f32>::from_params(
            BiquadType::LowShelf(gain_db),
            sample_rate.hz(),
            200.0.hz(),
            0.707,
        )
        .unwrap_or_else(|_| {
            Coefficients::<f32>::from_params(BiquadType::LowPass, sample_rate.hz(), 200.0.hz(), 0.707)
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
            Coefficients::<f32>::from_params(BiquadType::BandPass, sample_rate.hz(), 1000.0.hz(), 0.7).unwrap()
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
            Coefficients::<f32>::from_params(BiquadType::HighPass, sample_rate.hz(), 8000.0.hz(), 0.707)
                .unwrap()
        })
    }

    fn apply_eq_chain<S>(&self, source: S) -> EqSource<S>
    where
        S: Source<Item = f32> + Send + 'static,
    {
        let sample_rate = source.sample_rate() as f32;
        let low = Self::design_low_shelf(sample_rate, self.eq_low_db);
        let mid = Self::design_mid_peak(sample_rate, self.eq_mid_db);
        let high = Self::design_high_shelf(sample_rate, self.eq_high_db);

        EqSource::new(source, low, mid, high)
    }

    pub fn set_eq(&mut self, low_db: f32, mid_db: f32, high_db: f32) {
        self.eq_low_db = low_db.clamp(-15.0, 15.0);
        self.eq_mid_db = mid_db.clamp(-15.0, 15.0);
        self.eq_high_db = high_db.clamp(-15.0, 15.0);

        // If playing, rebuild to apply new filters
        if let Some(path) = self.track_path.clone() {
            let pos = self.position_seconds();
            let _ = self.rebuild_sink_at_position(&path, pos);
        }
    }
}

// Wrapper to apply three biquad filters while preserving Source semantics
struct EqSource<S>
where
    S: Source<Item = f32>,
{
    inner: S,
    low: DirectForm2Transposed<f32>,
    mid: DirectForm2Transposed<f32>,
    high: DirectForm2Transposed<f32>,
}

impl<S> EqSource<S>
where
    S: Source<Item = f32>,
{
    fn new(inner: S, low: Coefficients<f32>, mid: Coefficients<f32>, high: Coefficients<f32>) -> Self {
        Self {
            inner,
            low: DirectForm2Transposed::<f32>::new(low),
            mid: DirectForm2Transposed::<f32>::new(mid),
            high: DirectForm2Transposed::<f32>::new(high),
        }
    }
}

impl<S> Iterator for EqSource<S>
where
    S: Source<Item = f32>,
{
    type Item = f32;

    fn next(&mut self) -> Option<Self::Item> {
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
