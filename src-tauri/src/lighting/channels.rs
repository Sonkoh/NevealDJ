use serde::{Deserialize, Serialize};
use std::collections::HashMap;

const MAX_CHANNEL_INDEX: u16 = 512;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ChannelUpdate {
    pub id: String,
    pub value: u8,
}

#[derive(Clone, Debug, Serialize)]
pub struct ChannelUpdatePayload {
    pub updates: Vec<ChannelUpdate>,
}

#[derive(Clone, Debug)]
pub struct ChannelId {
    group: char,
    index: u16,
    key: String,
}

impl ChannelId {
    pub fn parse(raw: &str) -> Result<Self, String> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Err("lighting.channels.invalid_id".into());
        }

        let upper = trimmed.to_ascii_uppercase();
        let without_prefix = upper.strip_prefix("CH_").unwrap_or(&upper);
        let mut chars = without_prefix.chars();
        let group = chars.next().ok_or_else(|| "lighting.channels.invalid_id".to_string())?;
        if !(group >= 'A' && group <= 'P') {
            return Err("lighting.channels.invalid_group".into());
        }

        let mut rest: String = chars.collect();
        rest = rest.trim().trim_start_matches('_').to_string();
        if rest.is_empty() {
            return Err("lighting.channels.invalid_id".into());
        }
        if !rest.chars().all(|c| c.is_ascii_digit()) {
            return Err("lighting.channels.invalid_id".into());
        }

        let index: u16 = rest.parse().map_err(|_| "lighting.channels.invalid_id".to_string())?;
        if index > MAX_CHANNEL_INDEX {
            return Err("lighting.channels.out_of_range".into());
        }

        let key = format!("{}{:03}", group, index);
        Ok(Self { group, index, key })
    }

    pub fn key(&self) -> &str {
        &self.key
    }
}

#[derive(Clone, Debug, Default)]
pub struct ChannelStore {
    values: HashMap<String, u8>,
}

impl ChannelStore {
    pub fn new() -> Self {
        Self { values: HashMap::new() }
    }

    pub fn get(&self, id: &ChannelId) -> u8 {
        self.values.get(id.key()).copied().unwrap_or(0)
    }

    pub fn set(&mut self, id: &ChannelId, value: u8) {
        self.values.insert(id.key().to_string(), value);
    }
}
