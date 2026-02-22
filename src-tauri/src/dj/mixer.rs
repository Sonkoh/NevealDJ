use super::deck::Deck;

pub struct Equalization {
    iso: bool,
    low: u8,
    mid: u8,
    high: u8,
}

impl Equalization {
    fn new() -> Self {
        Self {
            iso: false,
            low: 128,
            mid: 128,
            high: 128,
        }
    }
}

pub struct MixerChannel {
    source: Deck,
    equalization: Equalization,
}

impl MixerChannel {
    fn new(id: u8) -> Self {
        Self {
            source: Deck::new(id),
            equalization: Equalization::new(),
        }
    }
}

pub struct Mixer {
    channels: Vec<MixerChannel>,
    cross_fader: u8,
}

impl Mixer {
    pub fn new(channels: Vec<u8>) -> Self {
        Self {
            channels: channels
                .into_iter()
                .map(MixerChannel::new)
                .collect(),
            cross_fader: 128,
        }
    }

    pub fn get_channel(&self, channel: u8) -> Option<&MixerChannel> {
        return self.channels
            .iter()
            .find(|ch| channel == ch.source.id())
    }

    pub fn get_channel_mut(&mut self, channel: u8) -> Option<&mut MixerChannel> {
        self.channels
            .iter_mut()
            .find(|ch| channel == ch.source.id())
    }

    pub fn get_deck(&self, channel: u8) -> Option<&Deck> {
        self.get_channel(channel).map(|ch| &ch.source)
    }

    pub fn get_deck_mut(&mut self, channel: u8) -> Option<&mut Deck> {
        self.get_channel_mut(channel).map(|ch| &mut ch.source)
    }

    pub fn deck_ids(&self) -> Vec<u8> {
        self.channels
            .iter()
            .map(|ch| ch.source.id())
            .collect()
    }

    pub fn deck_ids_for_track_path(&self, path: &str) -> Vec<u8> {
        self.channels
            .iter()
            .filter_map(|ch| {
                let track = ch.source.track()?;
                if track.path() == path {
                    Some(ch.source.id())
                } else {
                    None
                }
            })
            .collect()
    }
}
