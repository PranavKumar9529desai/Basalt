use std::path::{Path, PathBuf};
use std::sync::Arc;

use basalt_vault::VaultDb;

use crate::app_state::AppState;
use crate::config;

/// Simple djb2 hash — no external dep needed.
fn djb2_hash(s: &str) -> u32 {
    s.bytes().fold(5381u32, |acc, b| {
        acc.wrapping_mul(33).wrapping_add(b as u32)
    })
}

/// Derives a stable filename for the vault's redb cache from the vault's root
/// path. Uses the folder name + a simple 8-char hex hash of the full path so
/// two vaults with the same folder name don't collide.
fn db_filename(vault_path: &str) -> String {
    let folder_name = Path::new(vault_path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("vault");

    format!("{}_{:08x}.redb", folder_name, djb2_hash(vault_path))
}

pub(crate) fn db_path(vault_path: &str) -> PathBuf {
    crate::core::paths::app_cache_dir()
        .expect("app cache dir unavailable")
        .join(db_filename(vault_path))
}

/// Why a warm cache load did not produce a vault.
#[derive(Debug)]
pub enum CacheLoadError {
    /// Another live handle owns the cache file. The cache is healthy; a cold
    /// rebuild would fight that handle, so callers must not fall back to one.
    Busy,
    /// Missing, corrupt, unreadable, or superseded. A cold rebuild is safe
    /// (callers still re-check the generation afterwards).
    Unavailable(String),
}

impl std::fmt::Display for CacheLoadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Busy => f.write_str("vault database is in use by another session"),
            Self::Unavailable(reason) => f.write_str(reason),
        }
    }
}

/// Fast boot-path cache probe: does the vault's redb cache file exist?
///
/// The boot path only needs the warm/cold branch. Opening the database (and
/// any repair it needs after an unclean exit) belongs to the background lane,
/// which hydrates from it and publishes the tree; a synchronous open here
/// would put that cost in front of the first paint.
pub fn cache_exists(vault_path: &str) -> bool {
    db_path(vault_path).exists()
}

/// Fast cache load (redb). Populates `state.vault` directly from the redb
/// cache without running synchronous disk scans or cache reserialization
/// during boot. The install is generation-guarded: a vault switch that lands
/// while the cache is being read must win.
pub fn load_cached_vault(
    vault_path: &str,
    state: &AppState,
    token: &basalt_types::GenerationToken,
) -> Result<(usize, std::collections::HashMap<String, u64>), CacheLoadError> {
    let redb_file = db_path(vault_path);
    let db = match VaultDb::open_if_ready(&redb_file) {
        basalt_vault::VaultDbOpenIfReady::Ready(db) => db,
        basalt_vault::VaultDbOpenIfReady::Busy => return Err(CacheLoadError::Busy),
        basalt_vault::VaultDbOpenIfReady::Invalid => {
            return Err(CacheLoadError::Unavailable(
                "cache missing or invalid".to_string(),
            ))
        }
    };
    load_cached_vault_with_db(vault_path, state, token, db)
}

/// Hydrate `state.vault` from an already-open, validated [`VaultDb`] handle.
/// Avoids a redundant probe/close/reopen cycle on warm boot and warm switch.
pub fn load_cached_vault_with_db(
    vault_path: &str,
    state: &AppState,
    token: &basalt_types::GenerationToken,
    db: VaultDb,
) -> Result<(usize, std::collections::HashMap<String, u64>), CacheLoadError> {
    let mut vault = basalt_vault::Vault::new();
    db.populate_vault(&mut vault)
        .map_err(|error| CacheLoadError::Unavailable(format!("cache populate failed: {error}")))?;
    let note_count = vault.note_count();
    let mtimes = db.get_all_mtimes().unwrap_or_default();
    // Hold the session slot across resolve + install: a swap between
    // resolving the session and writing into it would land the loaded
    // vault in an object nobody reads, and the caller would then apply
    // this load's mtimes to the wrong session. The guard blocks the
    // swap for the duration of the install.
    let session_slot = state.session.read();
    let Some(session) = session_slot.as_ref() else {
        return Err(CacheLoadError::Unavailable(
            "cache load superseded".to_string(),
        ));
    };
    if !cache_load_target(session, token, Path::new(vault_path)) {
        return Err(CacheLoadError::Unavailable(
            "cache load superseded".to_string(),
        ));
    }
    if !install_cached_vault(session, token, vault, db) {
        return Err(CacheLoadError::Unavailable(
            "cache load superseded".to_string(),
        ));
    }
    Ok((note_count, mtimes))
}

/// Whether `session` is still the session a cache load may fill: same
/// generation, and the vault it was opened for (canonicalized on both sides).
fn cache_load_target(
    session: &crate::core::session::VaultSession,
    token: &basalt_types::GenerationToken,
    vault_path: &Path,
) -> bool {
    let wanted = basalt_types::path_utils::canonicalize(vault_path)
        .unwrap_or_else(|_| vault_path.to_path_buf());
    session.token == *token && !token.is_stale() && session.path == wanted
}

/// Install a hydrated vault + database pair into `session` only while `token`
/// still names the live generation.
///
/// The previous unconditional assignment ran after the caller's token check
/// and could land in a session that a newer vault switch had just replaced.
/// Holding the slot's write guard across the check makes "stale ⇒ no
/// assignment" atomic from the caller's point of view.
pub(crate) fn install_cached_vault(
    session: &crate::core::session::VaultSession,
    token: &basalt_types::GenerationToken,
    mut vault: basalt_vault::Vault,
    db: VaultDb,
) -> bool {
    let mut vault_guard = session.vault.write();
    let mut db_guard = session.vault_db.write();
    if session.token != *token || token.is_stale() {
        return false;
    }
    // The hydrated vault is a fresh `Vault`; reattach the session's sink so
    // app writes after warm boot still publish change batches.
    let publisher = Arc::clone(&session.change_publisher);
    vault.set_change_sink(Arc::new(move |change| publisher.record_app(change)));
    session.mark_vault_strings_persisted(
        vault.frontmatter_pool().len(),
        vault.interned_string_count(),
    );
    *vault_guard = vault;
    *db_guard = Some(db);
    true
}

/// Open (or reuse) the vault database for `vault_path`.
///
/// Holds the slot's write guard across `open_or_create` so two concurrent
/// callers can never both open the file. The loser of a lock race gets redb's
/// `DatabaseAlreadyOpen`, and under the old recreate-on-any-error policy that
/// path unlinked the winner's live database.
pub(crate) fn open_vault_db_if_missing(
    vault_db: &parking_lot::RwLock<Option<VaultDb>>,
    vault_path: &Path,
) -> Option<VaultDb> {
    let mut slot = vault_db.write();
    if let Some(db) = slot.as_ref() {
        return Some(db.clone());
    }
    let redb_file = db_path(&vault_path.to_string_lossy());
    match VaultDb::open_or_create(&redb_file) {
        Ok(db) => {
            *slot = Some(db.clone());
            Some(db)
        }
        Err(error) => {
            eprintln!("[vault-db] open failed ({}): {error}", redb_file.display());
            None
        }
    }
}

pub fn update_last_vault(vault_path: &str, state: &crate::app_state::AppState) {
    if let Err(error) = config::update_config(state, |config| {
        config.last_vault = Some(vault_path.to_string());
        config::register_vault_entry_in(config, vault_path);
    }) {
        eprintln!("[config] failed to record the last vault: {error}");
    }
}
/// Returns the directory where the tantivy search index for `vault_path` is stored.
/// Uses the same djb2 hash as `db_filename` so the index lives alongside the redb cache.
pub(crate) fn search_index_dir(vault_path: &str) -> std::path::PathBuf {
    crate::core::paths::app_cache_dir()
        .expect("app cache dir unavailable")
        .join(format!("search_{:08x}", djb2_hash(vault_path)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::GenerationSource;

    /// The warm cache loader used to assign unconditionally, after the
    /// caller's token check — a vault switch in that window clobbered the new
    /// session. A stale token must leave the session untouched.
    #[test]
    fn stale_token_never_assigns_the_loaded_vault() {
        let source = GenerationSource::new(7);
        let token = source.token();
        let session = crate::core::session::VaultSession::new(
            PathBuf::from("/cache-test-vault"),
            token.clone(),
        );
        let dir = tempfile::tempdir().unwrap();
        let db = VaultDb::open_or_create(&dir.path().join("cache.redb")).unwrap();
        let mut vault = basalt_vault::Vault::new();
        vault.add_note("note.md", "body");

        source.bump();
        assert!(!install_cached_vault(&session, &token, vault, db));
        assert_eq!(session.vault.read().note_count(), 0);
        assert!(session.vault_db.read().is_none());
    }

    #[test]
    fn cache_load_target_requires_the_session_vault_and_generation() {
        let source = GenerationSource::new(5);
        let token = source.token();
        let vault_dir = tempfile::tempdir().unwrap();
        let session = crate::core::session::VaultSession::new(
            basalt_types::path_utils::canonicalize(vault_dir.path()).unwrap(),
            token.clone(),
        );

        assert!(cache_load_target(&session, &token, vault_dir.path()));

        let other = tempfile::tempdir().unwrap();
        assert!(
            !cache_load_target(&session, &token, other.path()),
            "a load for another vault must not fill this session"
        );

        source.bump();
        assert!(
            !cache_load_target(&session, &token, vault_dir.path()),
            "a superseded generation must not fill this session"
        );
    }
}
