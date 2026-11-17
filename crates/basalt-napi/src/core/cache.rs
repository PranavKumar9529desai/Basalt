use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::host::Manager;
use basalt_vault::VaultDb;

use crate::app_state::AppState;
use crate::config::{load_config, save_config};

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

pub(crate) fn db_path(app: &crate::host::AppHandle, vault_path: &str) -> PathBuf {
    app.path()
        .app_cache_dir()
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

/// Fast (<0.05ms) check that the vault's redb cache exists and is valid.
/// Boot-path cache probe: the cached note count when the redb cache is
/// readable, `None` otherwise (missing/corrupt → cold boot). One open; the
/// full populate stays on the background lane.
///
/// A cache locked by a live handle reads as `None` here (the count cannot be
/// read without the lock); `load_cached_vault` reports that case as
/// [`CacheLoadError::Busy`] so its callers never cold-rebuild over a live
/// database.
pub fn cached_note_count(app: &crate::host::AppHandle, vault_path: &str) -> Option<u64> {
    VaultDb::cached_note_count(&db_path(app, vault_path))
}

/// Fast cache load (redb). Populates `state.vault` directly from the redb
/// cache without running synchronous disk scans or cache reserialization
/// during boot. The install is generation-guarded: a vault switch that lands
/// while the cache is being read must win.
pub fn load_cached_vault(
    vault_path: &str,
    state: &AppState,
    app: &crate::host::AppHandle,
    token: &basalt_types::GenerationToken,
) -> Result<(usize, std::collections::HashMap<String, u64>), CacheLoadError> {
    let redb_file = db_path(app, vault_path);
    match VaultDb::probe(&redb_file) {
        basalt_vault::VaultDbProbe::Busy => return Err(CacheLoadError::Busy),
        basalt_vault::VaultDbProbe::Invalid => {
            return Err(CacheLoadError::Unavailable(
                "cache missing or invalid".to_string(),
            ))
        }
        basalt_vault::VaultDbProbe::Ready => {}
    }
    let db = match VaultDb::open_or_create(&redb_file) {
        Ok(db) => db,
        Err(error) if error.is_database_already_open() => return Err(CacheLoadError::Busy),
        Err(error) => {
            return Err(CacheLoadError::Unavailable(format!(
                "cache open failed: {error}"
            )))
        }
    };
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
    app: &crate::host::AppHandle,
    vault_path: &Path,
) -> Option<VaultDb> {
    let mut slot = vault_db.write();
    if let Some(db) = slot.as_ref() {
        return Some(db.clone());
    }
    let redb_file = db_path(app, &vault_path.to_string_lossy());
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

pub fn update_last_vault(app: &crate::host::AppHandle, vault_path: &str) {
    let mut config = load_config(app);
    config.last_vault = Some(vault_path.to_string());
    save_config(app, &config);
    crate::config::register_vault_entry(app, vault_path);
}
/// Returns the directory where the tantivy search index for `vault_path` is stored.
/// Uses the same djb2 hash as `db_filename` so the index lives alongside the redb cache.
pub(crate) fn search_index_dir(
    app: &crate::host::AppHandle,
    vault_path: &str,
) -> std::path::PathBuf {
    app.path()
        .app_cache_dir()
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
