use crate::dj::track::Track;
use serde::{Deserialize, Serialize};

const HOT_CUE_SLOTS: usize = 8;

#[derive(Clone, Serialize, Deserialize)]
pub struct HotCue {
    playback: f64,
    loop_in_playback: Option<f64>,
    loop_out_playback: Option<f64>,
}

impl HotCue {
    pub fn new(
        playback: f64,
        loop_in_playback: Option<f64>,
        loop_out_playback: Option<f64>,
    ) -> Self {
        let mut hot_cue = Self {
            playback: 0.0,
            loop_in_playback: None,
            loop_out_playback: None,
        };
        hot_cue.set_playback(playback);
        hot_cue.set_loop(loop_in_playback, loop_out_playback);
        hot_cue
    }

    pub fn playback(&self) -> f64 {
        self.playback
    }

    pub fn loop_in_playback(&self) -> Option<f64> {
        self.loop_in_playback
    }

    pub fn loop_out_playback(&self) -> Option<f64> {
        self.loop_out_playback
    }

    pub fn set_playback(&mut self, playback: f64) {
        self.playback = if playback.is_finite() {
            playback.max(0.0)
        } else {
            0.0
        };
    }

    pub fn set_loop(&mut self, loop_in_playback: Option<f64>, loop_out_playback: Option<f64>) {
        self.loop_in_playback = loop_in_playback.and_then(|value| {
            if value.is_finite() {
                Some(value.max(0.0))
            } else {
                None
            }
        });
        self.loop_out_playback = loop_out_playback.and_then(|value| {
            if value.is_finite() {
                Some(value.max(0.0))
            } else {
                None
            }
        });
    }

    pub fn is_loop(&self) -> bool {
        matches!(
            (self.loop_in_playback, self.loop_out_playback),
            (Some(loop_in), Some(loop_out)) if loop_out > loop_in + 1e-6
        )
    }
}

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
    hot_cues: Vec<Option<HotCue>>,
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
            hot_cues: default_hot_cues(),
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

    pub fn hot_cues(&self) -> &[Option<HotCue>] {
        &self.hot_cues
    }

    pub fn hot_cue(&self, slot: usize) -> Option<&HotCue> {
        self.hot_cues.get(slot).and_then(|cue| cue.as_ref())
    }

    pub fn set_track(&mut self, track: Track) {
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
        self.hot_cues = default_hot_cues();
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

    pub fn set_hot_cues(&mut self, hot_cues: Vec<Option<HotCue>>) {
        self.hot_cues = normalize_hot_cues(hot_cues);
    }
}

fn sanitize_hot_cue(mut hot_cue: HotCue) -> HotCue {
    hot_cue.set_playback(hot_cue.playback());
    hot_cue.set_loop(hot_cue.loop_in_playback(), hot_cue.loop_out_playback());
    hot_cue
}

fn normalize_hot_cues(hot_cues: Vec<Option<HotCue>>) -> Vec<Option<HotCue>> {
    let mut normalized = hot_cues
        .into_iter()
        .take(HOT_CUE_SLOTS)
        .map(|cue| cue.map(sanitize_hot_cue))
        .collect::<Vec<_>>();

    if normalized.len() < HOT_CUE_SLOTS {
        normalized.resize(HOT_CUE_SLOTS, None);
    }

    normalized
}

fn default_hot_cues() -> Vec<Option<HotCue>> {
    vec![None; HOT_CUE_SLOTS]
}
