
use serde::Serialize;

#[derive(Clone, Serialize)]
pub struct Track {
    title: String,
    artist: String,
    bpm: f64,
    duration: f64,
}

impl Track {
    pub fn title(&self) -> &str {
        &self.title
    }

    pub fn artist(&self) -> &str {
        &self.artist
    }

    pub fn bpm(&self) -> f64 {
        self.bpm
    }

    pub fn duration(&self) -> f64 {
        self.duration
    }
}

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
}
