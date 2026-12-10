//! Neveal 2 desktop backend: DMX output engine + file helpers.

pub mod commands;
pub mod dmx;

use std::time::Duration;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(dmx::DmxEngine::new())
        .invoke_handler(tauri::generate_handler![
            commands::dmx_frame,
            commands::dmx_configure,
            commands::dmx_status,
            commands::dmx_blackout_all,
            commands::list_serial_ports,
            commands::save_text_file,
            commands::read_text_file,
            commands::app_data_dir,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Neveal 2");

    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            // Stop output threads cleanly; DMX devices keep holding the last frame.
            handle.state::<dmx::DmxEngine>().shutdown(Duration::from_millis(500));
        }
    });
}
