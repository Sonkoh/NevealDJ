//! Neveal 3 desktop backend: DMX output engine, system audio capture and file helpers.

pub mod audio;
pub mod commands;
pub mod dmx;

use std::time::Duration;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(dmx::DmxEngine::new())
        .manage(audio::Loopback::default())
        .invoke_handler(tauri::generate_handler![
            commands::dmx_frame,
            commands::dmx_configure,
            commands::dmx_status,
            commands::dmx_blackout_all,
            commands::list_serial_ports,
            commands::save_text_file,
            commands::read_text_file,
            commands::app_data_dir,
            audio::audio_outputs,
            audio::audio_loopback_start,
            audio::audio_loopback_stop,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Neveal 3");

    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            // Stop output threads cleanly; DMX devices keep holding the last frame.
            handle.state::<audio::Loopback>().stop();
            handle.state::<dmx::DmxEngine>().shutdown(Duration::from_millis(500));
        }
    });
}
