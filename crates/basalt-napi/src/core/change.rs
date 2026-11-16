//! Vault change signal (ADR-107).
//!
//! `Vault` journals the derived-data families each mutation invalidates; this
//! module drains that journal once per dispatch batch and emits a single
//! `vault://data-changed`. `vault://batch-file-changed` stays the external-only
//! watcher topic.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use basalt_types::GenerationToken;
use basalt_vault::journal::{ChangeBatch, DataFamily};
use basalt_vault::Vault;
use parking_lot::RwLock;
use serde::Serialize;

use crate::app_state::AppState;
use crate::core::session::VaultSession;
use crate::host::{AppHandle, Emitter, Manager};

pub use basalt_vault::journal::DataFamily as Family;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataChangedEvent {
    pub generation: u64,
    pub revision: u64,
    pub families: Vec<DataFamily>,
    pub paths: Vec<String>,
}

/// Take the next revision. Monotonic per session, assigned where the event is
/// emitted so ordering follows the dispatcher.
pub fn next_revision(revision: &AtomicU64) -> u64 {
    revision.fetch_add(1, Ordering::SeqCst) + 1
}

pub fn emit_batch(
    app: &AppHandle,
    token: &GenerationToken,
    revision: u64,
    batch: ChangeBatch,
) {
    if !token.is_current() {
        return;
    }
    let _ = app.emit(
        "vault://data-changed",
        DataChangedEvent {
            generation: token.id(),
            revision,
            families: batch.families.families().collect(),
            paths: batch.paths,
        },
    );
}

/// Drains one vault's journal when the surrounding dispatch batch ends.
///
/// A guard (rather than an explicit call at each endpoint) is what makes the
/// signal derivable: every handler is covered, including the ones added later.
pub struct ChangeGuard {
    vault: Arc<RwLock<Vault>>,
    app: AppHandle,
    token: GenerationToken,
    revision: Arc<AtomicU64>,
}

impl ChangeGuard {
    pub fn new(
        vault: Arc<RwLock<Vault>>,
        app: AppHandle,
        token: GenerationToken,
        revision: Arc<AtomicU64>,
    ) -> Self {
        Self {
            vault,
            app,
            token,
            revision,
        }
    }

    /// Guard for the active session, or `None` with no vault open.
    pub fn for_current_session() -> Option<Self> {
        let state: &'static AppState = crate::get_state();
        let session = state.session().ok()?;
        let app = state.app_handle.read().clone()?;
        Some(Self::from_session(&session, app))
    }

    pub fn from_session(session: &VaultSession, app: AppHandle) -> Self {
        Self {
            vault: Arc::clone(&session.vault),
            app,
            token: session.token.clone(),
            revision: Arc::clone(&session.data_revision),
        }
    }
}

impl Drop for ChangeGuard {
    fn drop(&mut self) {
        let batch = { self.vault.write().take_change_batch() };
        if let Some(batch) = batch {
            emit_batch(
                &self.app,
                &self.token,
                next_revision(&self.revision),
                batch,
            );
        }
    }
}

/// Emit the post-bulk-index signal: every derived family is stale because a
/// cold boot or full reindex rebuilt the vault.
pub fn emit_vault_indexed(app: &AppHandle) {
    let state = app.state::<AppState>();
    let Ok(session) = state.session() else {
        return;
    };
    emit_batch(
        app,
        &session.token,
        next_revision(&session.data_revision),
        ChangeBatch {
            families: basalt_vault::FamilyMask::TREE
                | basalt_vault::FamilyMask::TAGS
                | basalt_vault::FamilyMask::LINKS,
            paths: Vec::new(),
        },
    );
}
