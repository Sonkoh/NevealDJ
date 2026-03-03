use crate::lighting::channels::{ChannelId, ChannelUpdate, ChannelUpdatePayload};
use crate::lighting::workspace::Controller;
use tauri::{AppHandle, Emitter, State};

const LIGHTING_CHANNELS_CHANGED_EVENT: &str = "lighting_channels_changed";

#[tauri::command]
pub async fn get_lighting_channels(
    workspace: State<'_, Controller>,
    channels: Vec<String>,
) -> Result<Vec<ChannelUpdate>, String> {
    let store = workspace.channels().await;
    let mut resolved = Vec::with_capacity(channels.len());

    for raw in channels {
        let id = ChannelId::parse(&raw)?;
        let value = store.get(&id);
        resolved.push(ChannelUpdate { id: id.key().to_string(), value });
    }

    Ok(resolved)
}

#[tauri::command]
pub async fn set_lighting_channels(
    app: AppHandle,
    workspace: State<'_, Controller>,
    updates: Vec<ChannelUpdate>,
) -> Result<Vec<ChannelUpdate>, String> {
    let mut resolved = Vec::with_capacity(updates.len());
    for update in updates {
        let id = ChannelId::parse(&update.id)?;
        resolved.push((id, update.value));
    }

    let mut store = workspace.channels_mut().await;
    let mut applied = Vec::with_capacity(resolved.len());

    for (id, value) in resolved {
        store.set(&id, value);
        applied.push(ChannelUpdate { id: id.key().to_string(), value });
    }

    let _ = app.emit(LIGHTING_CHANNELS_CHANGED_EVENT, ChannelUpdatePayload { updates: applied.clone() });
    Ok(applied)
}
