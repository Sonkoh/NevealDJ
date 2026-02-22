use crate::dj::track::Track;
use serde::Serialize;

#[derive(Clone, Serialize)]
pub struct Deck {
    id: u8,
    playback: f64,
    playback_rate: f64,
    playing: bool,
    vinyl: bool,
    slip: bool,
    cue_playback: Option<f64>,
    track: Option<Track>,
}

impl Deck {
    pub fn new(id: u8) -> Self {
        Self {
            id,
            playing: false,
            playback: 0.0,
            playback_rate: 1.0,
            vinyl: false,
            slip: false,
            cue_playback: None,
            track: None,
        }
    }

    pub fn id(&self) -> u8 {
        self.id
    }

    pub fn playback(&self) -> f64 {
        self.playback
    }

    pub fn playback_rate(&self) -> f64 {
        self.playback_rate
    }

    pub fn playing(&self) -> bool {
        self.playing
    }

    pub fn vinyl(&self) -> bool {
        self.vinyl
    }

    pub fn slip(&self) -> bool {
        self.slip
    }

    pub fn track(&self) -> Option<&Track> {
        self.track.as_ref()
    }

    pub fn cue_playback(&self) -> Option<f64> {
        self.cue_playback
    }

    pub fn set_track (&mut self, track: Track) {
        self.track = Some(track);
    }

    pub fn clear_track(&mut self) {
        self.track = None;
        self.cue_playback = None;
    }

    pub fn set_playing(&mut self, playing: bool) {
        self.playing = playing;
    }

    pub fn set_playback(&mut self, playback: f64) {
        self.playback = playback.max(0.0);
    }

    pub fn set_playback_rate(&mut self, playback_rate: f64) {
        self.playback_rate = if playback_rate.is_finite() {
            playback_rate.max(0.0)
        } else {
            1.0
        };
    }

    pub fn set_vinyl(&mut self, vinyl: bool) {
        self.vinyl = vinyl;
    }

    pub fn set_slip(&mut self, slip: bool) {
        self.slip = slip;
    }

    pub fn set_cue_playback(&mut self, cue_playback: Option<f64>) {
        self.cue_playback = cue_playback.map(|value| value.max(0.0));
    }
}
