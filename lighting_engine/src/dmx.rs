use std::sync::{Mutex, OnceLock};

use anyhow::{ensure, Result};

pub const DMX_CHANNELS: usize = 512;

static DMX_BUS: OnceLock<Mutex<Dmx512>> = OnceLock::new();

#[derive(Debug)]
pub struct Dmx512 {
    pub(crate) channels: [u8; DMX_CHANNELS],
}

impl Dmx512 {
    pub fn new() -> Self {
        Self {
            channels: [0; DMX_CHANNELS],
        }
    }

    pub fn value(&self, channel: usize) -> Option<u8> {
        self.channels.get(channel).copied()
    }

    pub fn set_value(&mut self, channel: usize, value: u8) -> Result<()> {
        ensure!(channel < DMX_CHANNELS, "Channel {} out of range 0-{}", channel, DMX_CHANNELS - 1);
        self.channels[channel] = value;
        Ok(())
    }

    pub fn channels(&self) -> &[u8; DMX_CHANNELS] {
        &self.channels
    }
}

/// Initialize the shared DMX bus if it isn't already.
pub fn init_bus() -> &'static Mutex<Dmx512> {
    DMX_BUS.get_or_init(|| Mutex::new(Dmx512::new()))
}

/// Accessor for the shared DMX bus.
pub fn dmx_bus() -> &'static Mutex<Dmx512> {
    init_bus()
}

fn lock_bus() -> Result<std::sync::MutexGuard<'static, Dmx512>> {
    dmx_bus()
        .lock()
        .map_err(|_| anyhow::anyhow!("DMX bus poisoned"))
}

pub fn set_channel_value(channel: u32, value: u8) -> Result<()> {
    let mut bus = lock_bus()?;
    bus.set_value(channel as usize, value)
}

pub fn get_channel_value(channel: u32) -> Result<u8> {
    let bus = lock_bus()?;
    ensure!(
        (channel as usize) < DMX_CHANNELS,
        "Channel {} out of range 0-{}",
        channel,
        DMX_CHANNELS - 1
    );
    Ok(bus.channels[channel as usize])
}

pub fn snapshot() -> Result<[u8; DMX_CHANNELS]> {
    let bus = lock_bus()?;
    let mut out = [0u8; DMX_CHANNELS];
    out.copy_from_slice(bus.channels());
    Ok(out)
}
