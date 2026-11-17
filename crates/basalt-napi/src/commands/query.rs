use crate::host::State;
use basalt_tables::QueryResult;
use std::sync::Arc;

use crate::app_state::AppState;
use crate::error::AppError;

/// Execute a DQL query against the vault's indexed metadata.
///
/// Runs on a blocking worker: a synchronous query would stall the core's
/// command thread and freeze the renderer for its duration — the freeze mode
/// DQL blocks shared with task blocks before the async migration.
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
