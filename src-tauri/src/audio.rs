//! What the computer is playing, as mono PCM for Autoshow. On Windows an output device opened as an input
//! stream is captured in WASAPI loopback mode (nothing is recorded to disk). The stream lives in its own thread.

use serde::Serialize;
use tauri::ipc::{Channel, InvokeResponseBody};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoopbackInfo {
    pub rate: u32,
    pub device: String,
}

#[derive(Default)]
pub struct Loopback(parking_lot::Mutex<Option<std::sync::mpsc::Sender<()>>>);

impl Loopback {
    pub fn stop(&self) {
        // dropping the sender ends the capture thread, which drops the stream
        self.0.lock().take();
    }
}

#[tauri::command]
pub async fn audio_outputs() -> Result<Vec<String>, String> {
    imp::outputs()
}

/// Starts capturing; blocks of little-endian f32 mono samples arrive through `channel`. An empty block means the
/// stream broke (device unplugged, format changed) and has to be started again.
#[tauri::command]
pub async fn audio_loopback_start(device: Option<String>, channel: Channel<InvokeResponseBody>, state: tauri::State<'_, Loopback>) -> Result<LoopbackInfo, String> {
    state.stop();
    let (stop, info) = imp::start(device, channel)?;
    *state.0.lock() = Some(stop);
    Ok(info)
}

#[tauri::command]
pub async fn audio_loopback_stop(state: tauri::State<'_, Loopback>) -> Result<(), String> {
    state.stop();
    Ok(())
}

#[cfg(windows)]
mod imp {
    use super::*;
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use std::sync::mpsc;

    pub fn outputs() -> Result<Vec<String>, String> {
        let list = cpal::default_host().output_devices().map_err(|e| e.to_string())?;
        Ok(list.filter_map(|d| d.name().ok()).collect())
    }

    fn open(name: Option<String>, channel: Channel<InvokeResponseBody>) -> Result<(cpal::Stream, LoopbackInfo), String> {
        let host = cpal::default_host();
        let device = match name {
            Some(n) => host.output_devices().map_err(|e| e.to_string())?.find(|d| d.name().map(|x| x == n).unwrap_or(false)).ok_or("audio device not found")?,
            None => host.default_output_device().ok_or("no audio output device")?,
        };
        let config = device.default_output_config().map_err(|e| e.to_string())?;
        let info = LoopbackInfo { rate: config.sample_rate().0, device: device.name().unwrap_or_default() };
        let ch = config.channels() as usize;
        let broken = channel.clone();
        let on_error = move |_| {
            let _ = broken.send(InvokeResponseBody::Raw(Vec::new()));
        };
        let send = move |frames: usize, sample: &dyn Fn(usize) -> f32| {
            let mut out = Vec::with_capacity(frames * 4);
            for f in 0..frames {
                let mut s = 0.0;
                for c in 0..ch {
                    s += sample(f * ch + c);
                }
                out.extend_from_slice(&(s / ch as f32).to_le_bytes());
            }
            if !out.is_empty() {
                let _ = channel.send(InvokeResponseBody::Raw(out));
            }
        };
        let cfg = config.config();
        let stream = match config.sample_format() {
            cpal::SampleFormat::F32 => device.build_input_stream(&cfg, move |d: &[f32], _: &_| send(d.len() / ch, &|i| d[i]), on_error, None),
            cpal::SampleFormat::I16 => device.build_input_stream(&cfg, move |d: &[i16], _: &_| send(d.len() / ch, &|i| d[i] as f32 / 32768.0), on_error, None),
            cpal::SampleFormat::I32 => device.build_input_stream(&cfg, move |d: &[i32], _: &_| send(d.len() / ch, &|i| d[i] as f32 / 2147483648.0), on_error, None),
            f => return Err(format!("unsupported sample format {f}")),
        }
        .map_err(|e| e.to_string())?;
        stream.play().map_err(|e| e.to_string())?;
        Ok((stream, info))
    }

    pub fn start(name: Option<String>, channel: Channel<InvokeResponseBody>) -> Result<(mpsc::Sender<()>, LoopbackInfo), String> {
        let (stop, stopped) = mpsc::channel::<()>();
        let (tx, rx) = mpsc::channel();
        std::thread::Builder::new()
            .name("audio-loopback".into())
            .spawn(move || match open(name, channel) {
                Ok((stream, info)) => {
                    let _ = tx.send(Ok(info));
                    let _ = stopped.recv(); // until the sender is dropped
                    drop(stream);
                }
                Err(e) => {
                    let _ = tx.send(Err(e));
                }
            })
            .map_err(|e| e.to_string())?;
        let info = rx.recv().map_err(|e| e.to_string())??;
        Ok((stop, info))
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    pub fn outputs() -> Result<Vec<String>, String> {
        Ok(Vec::new())
    }
    pub fn start(_: Option<String>, _: Channel<InvokeResponseBody>) -> Result<(std::sync::mpsc::Sender<()>, LoopbackInfo), String> {
        Err("system audio capture is only available on Windows".into())
    }
}
