use crate::lighting::workspace::{LightingState, LightingWorkspaceHandler};
use tauri::{AppHandle, Emitter, State};

#[tauri::command]
pub async fn get_lighting_state(
    workspace: State<'_, LightingWorkspaceHandler>,
) -> Result<LightingState, String> {
    let state = workspace.state().await;
    Ok(state.clone())
}

#[tauri::command]
pub async fn set_lighting_state(
    app: AppHandle,
    workspace: State<'_, LightingWorkspaceHandler>,
    next: LightingState,
) -> Result<LightingState, String> {
    {
        let mut state = workspace.state_mut().await;
        *state = next.clone();
    }
    workspace.bump_version();
    let _ = app.emit("lighting_state_changed", &next);
    Ok(next)
}
