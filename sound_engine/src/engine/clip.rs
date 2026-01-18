use rodio::{Decoder, OutputStreamHandle, Sink, Source};
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

pub struct ClipPlayer {
    is_playing: bool,
    position_seconds: f32,
    playback_started_at: Option<Instant>,
    playback_rate: f32,
    track_path: Option<PathBuf>,
    loaded_track: Option<String>,
    sink: Option<Sink>,
    output_handle: OutputStreamHandle,
}

impl ClipPlayer {
    pub fn new(output_handle: OutputStreamHandle) -> Self {
        Self {
            is_playing: false,
            position_seconds: 0.0,
            playback_started_at: None,
            playback_rate: 1.0,
            track_path: None,
            loaded_track: None,
            sink: None,
            output_handle,
        }
    }

    pub fn is_playing(&self) -> bool {
        self.is_playing
    }

    pub fn loaded_track(&self) -> Option<&String> {
        self.loaded_track.as_ref()
    }

    pub fn playback_rate(&self) -> f32 {
        self.playback_rate
    }

    pub fn position_seconds(&self) -> f32 {
        if let (true, Some(started_at)) = (self.is_playing, self.playback_started_at) {
            let elapsed = started_at.elapsed().as_secs_f32();
            return self.position_seconds + elapsed * self.playback_rate;
        }
        self.position_seconds
    }

    pub fn load_track(&mut self, track_path: &Path) -> Result<(), String> {
        self.rebuild_sink_at_position(track_path, 0.0)?;
        self.position_seconds = 0.0;
        self.playback_started_at = None;
        self.track_path = Some(track_path.to_path_buf());
        self.loaded_track = track_path
            .file_name()
            .map(|name| name.to_string_lossy().to_string());
        self.is_playing = false;
        if let Some(sink) = &self.sink {
            sink.pause();
        }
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

    pub fn play(&mut self) -> Result<(), String> {
        self.sync_position_with_clock();
        let sink = self.sink.as_ref().ok_or_else(|| "No track loaded".to_string())?;
        sink.play();
        self.is_playing = true;
        self.playback_started_at = Some(Instant::now());
        Ok(())
    }

    pub fn pause(&mut self) {
        self.sync_position_with_clock();
        if let Some(sink) = &self.sink {
            sink.pause();
        }
        self.is_playing = false;
        self.playback_started_at = None;
    }

    pub fn set_position_seconds(&mut self, seconds: f32) -> Result<(), String> {
        let path = match self.track_path.as_ref() {
            Some(p) => p.clone(),
            None => return Err("No track loaded".into()),
        };

        let target_seconds = seconds.max(0.0);
        self.position_seconds = target_seconds;
        self.playback_started_at = if self.is_playing {
            Some(Instant::now())
        } else {
            None
        };

        let was_playing = self.is_playing;
        self.rebuild_sink_at_position(&path, target_seconds)?;
        if was_playing {
            if let Some(sink) = &self.sink {
                sink.play();
                self.is_playing = true;
                self.playback_started_at = Some(Instant::now());
            }
        } else if let Some(sink) = &self.sink {
            sink.pause();
        }
        Ok(())
    }

    pub fn set_playback_rate(&mut self, rate: f32) {
        let clamped = rate.clamp(0.25, 4.0);
        self.sync_position_with_clock();
        self.playback_rate = clamped;
        if let Some(sink) = &self.sink {
            sink.set_speed(clamped);
        }
    }

    fn sync_position_with_clock(&mut self) {
        if let (true, Some(started_at)) = (self.is_playing, self.playback_started_at.take()) {
            let elapsed = started_at.elapsed().as_secs_f32();
            self.position_seconds += elapsed * self.playback_rate;
            self.playback_started_at = Some(Instant::now());
        } else if self.is_playing {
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
        let sink = Sink::try_new(&self.output_handle)
            .map_err(|err| format!("Audio sink error: {}", err))?;
        sink.append(skipped.speed(self.playback_rate));
        sink.pause();
        self.sink = Some(sink);
        Ok(())
    }
}
