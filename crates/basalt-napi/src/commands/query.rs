use std::sync::Arc;
use basalt_tables::QueryResult;
use crate::tauri::State;

use crate::app_state::AppState;
use crate::error::AppError;

/// Execute a DQL query against the vault's indexed metadata.
///
/// blocks the WebView renderer on Linux WebKitGTK for the duration of the
/// query — the same freeze mode DQL blocks shared with task blocks before
/// the async migration.
pub async fn run_query(dql: String, state: State<'_, AppState>) -> Result<QueryResult, AppError> {
    let session = state.session()?;
    let vault = Arc::clone(&session.vault);
    tokio::task::spawn_blocking(move || {
        let guard = vault.read();
        basalt_tables::execute_query(&guard, &dql).map_err(|e| AppError::Query(e.to_string()))
    })
    .await
    .map_err(|e| AppError::Io(format!("dql query task failed: {e}")))?
}
