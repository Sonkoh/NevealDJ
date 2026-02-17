use crate::dj::track::Track;
use serde::Serialize;

#[derive(Clone, Serialize)]
pub struct Deck {
    id: u8,
    playback: f64,
    playing: bool,
    track: Option<Track>,
}

impl Deck {
    pub fn new(id: u8) -> Self {
        Self {
            id,
            playing: false,
            playback: 0.0,
            track: None,
        }
    }

    pub fn id(&self) -> u8 {
        self.id
    }

    pub fn playback(&self) -> f64 {
        self.playback
    }

    pub fn playing(&self) -> bool {
        self.playing
    }

    pub fn track(&self) -> Option<&Track> {
        self.track.as_ref()
    }

    pub fn set_track (&mut self, track: Track) {
        self.track = Some(track);
    }
}
