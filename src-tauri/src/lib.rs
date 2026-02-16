mod dj;
use dj::workspace::WorkspaceHandler;

pub fn run() {
    let workspace = WorkspaceHandler::new();
    let mut builder = tauri::Builder::default();

    #[cfg(target_os = "windows")]
    {
        builder = builder.plugin(tauri_plugin_decorum::init());
    }
    
    builder = builder
        .manage(workspace)
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init());

    builder
        .invoke_handler(tauri::generate_handler![dj::commands::deck::get_deck])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
