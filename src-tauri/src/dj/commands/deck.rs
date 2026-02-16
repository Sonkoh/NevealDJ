use tauri::State;
use crate::dj::deck::Deck;
use crate::dj::workspace::WorkspaceHandler;

#[tauri::command]
pub async fn get_deck(workspace: State<'_, WorkspaceHandler>, id: u8) -> Result<Option<Deck>, String> {
    Ok(workspace.mixer().await.get_deck(id).cloned())
}
