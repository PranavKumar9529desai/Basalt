//! Plugin manager IPC (ADR-046). The frontend's plugin-manager settings
//! section lists plugins, toggles them, and routes palette commands back.

use basalt_plugin_host::PluginId;

use crate::app_state::AppState;
use crate::core::plugins::{
    dispatch_event_unlocked, ensure_booted, execute_command_unlocked, with_host_mut,
};
use crate::error::{AppError, AppResult};

/// Every installed plugin's status, in dependency order.
///
/// A vault with no plugins is a valid state, not an error: `ensure_booted`
/// defers host construction and there is nothing to report, so return an empty
/// list rather than failing the manager UI's boot request.
pub async fn list_plugins(
    state: &AppState,
) -> AppResult<Vec<basalt_plugin_host::PluginInfo>> {
    ensure_booted(&state).await?;
    let plugins = state.plugins.clone();
    tokio::task::spawn_blocking(
        move || -> AppResult<Vec<basalt_plugin_host::PluginInfo>> {
            let guard = plugins.lock();
            match guard.as_ref() {
                Some((_, host)) => Ok(host.plugins()),
                None => Ok(Vec::new()),
            }
        },
    )
    .await
    .map_err(|e| AppError::Other(format!("plugin task panicked: {e}")))?
}

/// Enable/disable a plugin by id. Returns the refreshed plugin list so the
/// manager UI re-renders from one round-trip.
pub async fn set_plugin_enabled(
    id: String,
    enabled: bool,
    state: &AppState,
) -> AppResult<Vec<basalt_plugin_host::PluginInfo>> {
    ensure_booted(&state).await?;
    let plugin_id = PluginId::from(id);
    with_host_mut(&state, move |host| {
        if enabled {
            host.enable(&plugin_id)?;
        } else {
            host.disable(&plugin_id)?;
        }
        Ok(host.plugins())
    })
    .await
}

/// Route a plugin command id to its owning plugin's `handle-command` export.
/// The guest runs on a loaned store with the host lock released, so a
/// blocking port call (e.g. `ui::prompt`) cannot stall other plugins.
pub async fn run_plugin_command(command_id: String, state: &AppState) -> AppResult<()> {
    ensure_booted(&state).await?;
    let plugins = state.plugins.clone();
    tokio::task::spawn_blocking(move || execute_command_unlocked(&plugins, &command_id))
        .await
        .map_err(|e| AppError::Other(format!("plugin task panicked: {e}")))?
}

/// Dispatch an event from the webview into the booted plugin host (ADR-049).
pub async fn dispatch_plugin_event(
    event: String,
    payload: String,
    state: &AppState,
) -> AppResult<()> {
    ensure_booted(&state).await?;
    let plugins = state.plugins.clone();
    tokio::task::spawn_blocking(move || {
        dispatch_event_unlocked(&plugins, &event, &payload);
        Ok(())
    })
    .await
    .map_err(|e| AppError::Other(format!("plugin task panicked: {e}")))?
}

/// Complete a `ui::prompt` request from the webview modal (0.2.0 WIT). `None`
/// means the user cancelled; the blocked guest call returns an Err either way.
pub fn plugin_ui_prompt_result(
    prompt_id: u64,
    value: Option<String>,
    state: &AppState,
) -> AppResult<()> {
    state.plugin_prompts.resolve(prompt_id, value);
    Ok(())
}
