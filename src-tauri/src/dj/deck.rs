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
    cue_previewing: bool,
    #[serde(skip_serializing)]
    cue_hold_origin_playback: Option<f64>,
    #[serde(skip_serializing)]
    cue_hold_return_playback: Option<f64>,
    loop_in_playback: Option<f64>,
    loop_out_playback: Option<f64>,
    loop_active: bool,
    loop_size_beats: f64,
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
            cue_previewing: false,
            cue_hold_origin_playback: None,
            cue_hold_return_playback: None,
            loop_in_playback: None,
            loop_out_playback: None,
            loop_active: false,
            loop_size_beats: 4.0,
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

    pub fn cue_previewing(&self) -> bool {
        self.cue_previewing
    }

    pub fn cue_hold_origin_playback(&self) -> Option<f64> {
        self.cue_hold_origin_playback
    }

    pub fn cue_hold_return_playback(&self) -> Option<f64> {
        self.cue_hold_return_playback
    }

    pub fn loop_in_playback(&self) -> Option<f64> {
        self.loop_in_playback
    }

    pub fn loop_out_playback(&self) -> Option<f64> {
        self.loop_out_playback
    }

    pub fn loop_active(&self) -> bool {
        self.loop_active
    }

    pub fn loop_size_beats(&self) -> f64 {
        self.loop_size_beats
    }

    pub fn set_track (&mut self, track: Track) {
        self.track = Some(track);
    }

    pub fn clear_track(&mut self) {
        self.track = None;
        self.cue_playback = None;
        self.cue_previewing = false;
        self.cue_hold_origin_playback = None;
        self.cue_hold_return_playback = None;
        self.loop_in_playback = None;
        self.loop_out_playback = None;
        self.loop_active = false;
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

    pub fn set_cue_previewing(&mut self, cue_previewing: bool) {
        self.cue_previewing = cue_previewing;
    }

    pub fn set_cue_hold_origin_playback(&mut self, playback: Option<f64>) {
        self.cue_hold_origin_playback = playback.map(|value| value.max(0.0));
    }

    pub fn set_cue_hold_return_playback(&mut self, playback: Option<f64>) {
        self.cue_hold_return_playback = playback.map(|value| value.max(0.0));
    }

    pub fn clear_cue_hold_state(&mut self) {
        self.cue_previewing = false;
        self.cue_hold_origin_playback = None;
        self.cue_hold_return_playback = None;
    }

    pub fn set_loop_in_playback(&mut self, playback: Option<f64>) {
        self.loop_in_playback = playback.map(|value| value.max(0.0));
    }

    pub fn set_loop_out_playback(&mut self, playback: Option<f64>) {
        self.loop_out_playback = playback.map(|value| value.max(0.0));
    }

    pub fn set_loop_active(&mut self, active: bool) {
        self.loop_active = active;
    }

    pub fn set_loop_size_beats(&mut self, beats: f64) {
        self.loop_size_beats = if beats.is_finite() {
            beats.max(1.0 / 64.0).min(64.0)
        } else {
            4.0
        };
    }
}
