//! Vault change signal (ADR-107).
//!
//! One event per mutation batch, carrying the absolute revision and the
//! `DataFamily` set the batch touched. Renderers re-derive only those families;
//! `vault://batch-file-changed` stays the external-only watcher topic.

use std::sync::atomic::{AtomicU64, Ordering};

use basalt_types::GenerationToken;
use serde::Serialize;

use crate::host::{AppHandle, Emitter, Manager};

/// Closed set of vault-derived read groups. A view belongs to exactly one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DataFamily {
    Tree,
    Tags,
    Links,
    Assets,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataChangedEvent {
    pub generation: u64,
    pub revision: u64,
    pub families: Vec<DataFamily>,
    pub paths: Vec<String>,
}

/// Take the next session revision. Monotonic per session, assigned where the
/// event is emitted so ordering follows the dispatcher.
pub fn next_revision(revision: &AtomicU64) -> u64 {
    revision.fetch_add(1, Ordering::SeqCst) + 1
}

/// Emit `vault://data-changed` for a drained batch. Events from a superseded
/// vault generation are dropped, matching the ADR-065 session discipline.
pub fn emit_data_changed(
    app: &AppHandle,
    token: &GenerationToken,
    revision: u64,
    families: &[DataFamily],
    paths: &[String],
) {
    if !token.is_current() {
        return;
    }
    let _ = app.emit(
        "vault://data-changed",
        DataChangedEvent {
            generation: token.id(),
            revision,
            families: families.to_vec(),
            paths: paths.to_vec(),
        },
    );
}

/// Emit the post-bulk-index signal: every derived family is stale because a
/// cold boot or full reindex rebuilt the vault.
pub fn emit_vault_indexed(app: &AppHandle) {
    let state = app.state::<crate::app_state::AppState>();
    let Ok(session) = state.session() else {
        return;
    };
    emit_data_changed(
        app,
        &session.token,
        next_revision(&session.data_revision),
        &[DataFamily::Tree, DataFamily::Tags, DataFamily::Links],
        &[],
    );
}
