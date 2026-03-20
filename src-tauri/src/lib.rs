mod dj;
mod lighting;

use dj::workspace::WorkspaceHandler;
use lighting::workspace::Controller;
use tauri::Manager;

pub fn run() {
    let workspace = WorkspaceHandler::new();
    let lighting_controller = Controller::new();
    let mut builder = tauri::Builder::default();

    #[cfg(target_os = "windows")]
    {
        builder = builder.plugin(tauri_plugin_decorum::init());
    }

    builder = builder
        .manage(workspace)
        .manage(lighting_controller)
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let workspace = app.state::<WorkspaceHandler>().inner().clone();
            workspace.start_deck_state_broadcast(app.handle().clone());
            let lighting_controller = app.state::<Controller>().inner().clone();
            lighting_controller.start_lighting_state_broadcast(app.handle().clone());
            Ok(())
        });

    builder = builder.invoke_handler(tauri::generate_handler![
        dj::commands::deck::get_deck,
        dj::commands::deck::get_waveform,
        dj::commands::deck::get_track_tempo,
        dj::commands::deck::get_track_source_tempo,
        dj::commands::deck::set_deck_playback_rate,
        dj::commands::deck::set_deck_pitch_bend,
        dj::commands::deck::set_deck_vinyl,
        dj::commands::deck::set_deck_slip,
        dj::commands::deck::set_deck_cue,
        dj::commands::deck::trigger_deck_hotcue,
        dj::commands::deck::cue_deck_press,
        dj::commands::deck::cue_deck_release,
        dj::commands::deck::toggle_deck_loop_out,
        dj::commands::deck::reloop_deck,
        dj::commands::deck::toggle_deck_auto_loop,
        dj::commands::deck::scale_deck_loop_size,
        dj::commands::deck::set_track_tempo,
        dj::commands::deck::analyze_track,
        dj::commands::deck::get_waveform_chunk,
        dj::commands::deck::get_beatgrid,
        dj::commands::deck::load_deck,
        dj::commands::deck::eject_deck,
        dj::commands::deck::play_deck,
        dj::commands::deck::seek_deck,
        dj::commands::deck::pause_deck,
        dj::commands::deck::get_browser,
        dj::commands::deck::get_browser_tracks,
        dj::commands::deck::get_browser_track,

        // Lighting 

        lighting::commands::state::get_lighting_state,
        lighting::commands::state::set_lighting_state,
        lighting::commands::channels::get_lighting_channels,
        lighting::commands::channels::set_lighting_channels,
        lighting::commands::rekordbox::get_rekordbox_version,
        lighting::commands::rekordbox::get_rekordbox_deck_times
    ]);

    builder
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
