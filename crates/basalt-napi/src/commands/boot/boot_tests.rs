//! ADR-038 boot-stage transition tests. Command-level: the stage, its
//! generation guards, the bounded wait, and the generation-keyed tree bytes.
//! The host command wrappers over these are thin by design.

use std::sync::Arc;
use std::time::Duration;

use super::{wait_for_ready, BootResult};
use crate::app_state::{AppState, BootStage};

fn boot_result(status: &str) -> BootResult {
    BootResult {
        vault_path: Some("/vault".into()),
        note_count: 0,
        status: status.into(),
        tree: Vec::new(),
        settings: Default::default(),
        vault_settings: Default::default(),
        workspace: Default::default(),
        workspace_recovery: None,
        timings: Default::default(),
        indexing: false,
        theme_bundle: None,
    }
}

fn ready_result(status: &str) -> Arc<BootResult> {
    Arc::new(boot_result(status))
}

#[test]
fn ready_is_served_for_its_own_and_newer_generations() {
    let state = AppState::default();
    assert!(state.ready_boot(0).is_none(), "Empty serves nothing");

    let published = state.publish_ready(0, ready_result("loaded_cache"));
    assert!(published, "Empty -> Ready{{0}} is a valid first transition");
    assert!(state.ready_boot(0).is_some());
    assert!(
        state.ready_boot(1).is_none(),
        "a stale Ready must not satisfy a newer generation"
    );
}

#[test]
fn claim_then_publish_from_another_thread_serves_the_result() {
    let state = Arc::new(AppState::default());
    assert!(state.claim_booting(0));
    assert_eq!(state.booting_generation(), Some(0));

    let lane_state = Arc::clone(&state);
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(20));
        lane_state.publish_ready(0, ready_result("cold_boot"));
    });

    let served = wait_for_ready(&state, 0).expect("the wait closes the invoke-beats-lane race");
    assert_eq!(served.status, "cold_boot");
}

#[test]
fn empty_stage_falls_through_to_inline_compute() {
    let state = AppState::default();
    assert!(
        wait_for_ready(&state, 0).is_none(),
        "no lane claimed this generation — the caller computes"
    );
}

#[test]
fn superseded_lane_never_publishes_and_newer_lane_can() {
    let state = AppState::default();
    state.claim_booting(0);
    state.generation_source.bump();

    assert!(
        !state.publish_ready(0, ready_result("boot_superseded")),
        "a lane whose generation moved on must not write Ready"
    );
    assert!(state.ready_boot(0).is_none(), "and nothing stale is served");

    // The newer lane owns the stage from here.
    assert!(state.claim_booting(1));
    assert!(state.publish_ready(1, ready_result("loaded_cache")));
    assert_eq!(
        state.ready_boot(1).map(|b| b.status.clone()).as_deref(),
        Some("loaded_cache")
    );
}

#[test]
fn vault_switch_under_load_serves_the_newer_generation() {
    let state = AppState::default();
    state.publish_ready(0, ready_result("old_vault"));
    state.generation_source.bump();
    state.claim_booting(1);
    state.publish_ready(1, ready_result("new_vault"));

    let served = wait_for_ready(&state, 0).expect("the newer lane settles the invoke");
    assert_eq!(served.status, "new_vault");
}

#[test]
fn failed_lane_drops_its_claim_so_the_waiter_falls_through() {
    let state = AppState::default();
    state.claim_booting(0);
    state.fail_boot_stage(0);
    assert_eq!(state.booting_generation(), None);
    assert!(wait_for_ready(&state, 0).is_none());

    state.fail_boot_stage(0); // idempotent — no panic, no resurrection
    assert!(wait_for_ready(&state, 0).is_none());
}

#[test]
fn claim_loses_when_a_newer_lane_already_claimed() {
    let state = AppState::default();
    assert!(state.claim_booting(1));
    assert!(
        !state.claim_booting(0),
        "the older lane must not steal the stage back"
    );
    assert_eq!(state.booting_generation(), Some(1));
}

#[test]
fn repeat_publish_for_the_same_generation_is_a_no_op() {
    let state = AppState::default();
    assert!(state.publish_ready(0, ready_result("first")));
    assert!(
        !state.publish_ready(0, ready_result("second")),
        "first writer wins; no duplicate readiness events"
    );
    assert_eq!(
        state.ready_boot(0).map(|b| b.status.clone()).as_deref(),
        Some("first")
    );
}

#[test]
fn tree_bytes_are_a_cache_not_a_handoff() {
    let state = AppState::default();
    let token = state.generation_token();
    state.publish_tree_bytes(
        &token,
        "/vault",
        vec![1, 2, 3],
        (0, 0),
        basalt_types::FileSortOrder::NameAsc,
        true,
    );

    assert_eq!(
        state.cached_tree_bytes("/vault").map(|b| b.to_vec()),
        Some(vec![1, 2, 3])
    );
    assert_eq!(
        state.cached_tree_bytes("/vault").map(|b| b.to_vec()),
        Some(vec![1, 2, 3]),
        "served repeatedly — the one-shot consume is gone"
    );
    assert_eq!(state.cached_tree_bytes("/other"), None, "path-scoped");
}

#[test]
fn stale_generation_tree_bytes_are_not_served() {
    let state = AppState::default();
    let token0 = state.generation_token();
    state.publish_tree_bytes(
        &token0,
        "/vault",
        vec![9],
        (0, 0),
        basalt_types::FileSortOrder::NameAsc,
        true,
    );
    let token1 = state.generation_source.bump();

    assert_eq!(
        state.cached_tree_bytes("/vault").map(|b| b.to_vec()),
        None,
        "invariant 1: stale-vault serving is structurally impossible"
    );

    // A superseded lane cannot poison the cache for the newer generation.
    state.publish_tree_bytes(
        &token0,
        "/vault",
        vec![7],
        (0, 0),
        basalt_types::FileSortOrder::NameAsc,
        true,
    );
    assert_eq!(state.cached_tree_bytes("/vault").map(|b| b.to_vec()), None);

    state.publish_tree_bytes(
        &token1,
        "/vault",
        vec![8],
        (0, 0),
        basalt_types::FileSortOrder::NameAsc,
        true,
    );
    assert_eq!(
        state.cached_tree_bytes("/vault").map(|b| b.to_vec()),
        Some(vec![8])
    );
}

#[test]
fn republish_from_indexed_vault_serves_bytes() {
    let root = std::env::temp_dir().join("basalt-boot-stage-test");
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("note.md"), "# note").unwrap();
    let note_path = root.join("note.md").to_string_lossy().to_string();
    let state = AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.clone(),
        state.generation_token(),
    ));
    session.vault.write().add_note(&note_path, "# note");
    *state.session.write() = Some(session);
    crate::app_state::republish_tree_cache(&state, &root.to_string_lossy());

    let bytes = state
        .cached_tree_bytes(&root.to_string_lossy())
        .expect("the watcher-lane republish serves bytes");
    assert!(!bytes.is_empty(), "a populated index encodes rows");

    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn republish_falls_back_to_the_walk_when_the_index_is_empty() {
    let state = AppState::default();
    // No notes: the in-memory build is empty, so the lane keeps the disk-walk
    // path for folder suggestions and publishes no bytes.
    crate::app_state::republish_tree_cache(&state, "/nonexistent-vault");
    assert!(
        state.cached_tree_bytes("/nonexistent-vault").is_none(),
        "an empty index must not publish an empty tree over good bytes"
    );
}

#[test]
fn boot_stage_enum_starts_empty() {
    let state = AppState::default();
    let guard = state.boot_stage.read();
    assert!(matches!(&*guard, BootStage::Empty));
}

#[test]
fn invalidating_the_tree_cache_forces_a_rebuild() {
    let state = AppState::default();
    let token = state.generation_token();
    state.publish_tree_bytes(
        &token,
        "/vault",
        vec![1, 2, 3],
        (0, 0),
        basalt_types::FileSortOrder::NameAsc,
        true,
    );
    assert!(state.cached_tree_bytes("/vault").is_some());

    state.invalidate_tree_cache();
    assert!(
        state.cached_tree_bytes("/vault").is_none(),
        "an app-initiated write must not leave the previous tree servable"
    );
}

#[test]
fn session_generation_remains_current_across_indexing_jobs() {
    let state = AppState::default();
    let session_token = state.generation_token();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/test-vault"),
        session_token.clone(),
    ));
    *state.session.write() = Some(session.clone());

    // Cache tree is published for the session
    state.publish_tree_bytes(
        &session_token,
        "/test-vault",
        vec![42],
        (0, 0),
        basalt_types::FileSortOrder::NameAsc,
        true,
    );
    assert_eq!(
        state.cached_tree_bytes("/test-vault").map(|b| b.to_vec()),
        Some(vec![42])
    );

    // Worker gets initial indexing token
    let index_token_0 = session.indexing_source.token();
    assert!(index_token_0.is_current());

    // Reindex bumps only the session's indexing source
    let index_token_1 = session.indexing_source.bump();
    assert!(index_token_1.is_current());
    assert!(
        index_token_0.is_stale(),
        "Old indexing job must become stale"
    );

    // Session token and cached tree must remain intact and valid
    assert!(
        session.token.is_current(),
        "Session token must remain current after reindex"
    );
    assert!(!session.token.is_stale());
    assert_eq!(state.generation_token().id(), session.token.id());
    assert_eq!(
        state.cached_tree_bytes("/test-vault").map(|b| b.to_vec()),
        Some(vec![42]),
        "Tree cache must remain servable across reindexes"
    );
}

#[test]
fn graph_tree_cache_is_rejected_after_vault_graph_changes() {
    let state = AppState::default();
    let token = state.generation_token();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault"),
        token.clone(),
    ));
    *state.session.write() = Some(session.clone());
    let source_revision = session.vault.read().graph_revision();

    state.publish_tree_bytes(
        &token,
        "/vault",
        vec![1],
        source_revision,
        basalt_types::FileSortOrder::NameAsc,
        true,
    );
    assert!(session
        .cached_tree(
            &state.cached_tree,
            &session.vault.read(),
            Some(basalt_types::FileSortOrder::NameAsc)
        )
        .is_some());

    session.vault.write().add_note("new.md", "# new note");
    assert!(session
        .cached_tree(
            &state.cached_tree,
            &session.vault.read(),
            Some(basalt_types::FileSortOrder::NameAsc)
        )
        .is_none());
}

#[test]
fn session_epoch_advances_on_install_and_clear() {
    let state = AppState::default();
    let initial = state.session_epoch();
    assert_ne!(initial.core_instance_id, 0, "core instance id is nonzero");
    assert_eq!(initial.vault_epoch, 0);

    let token = state.generation_token();
    let session = Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault"),
        token.clone(),
    ));
    assert!(super::install_session_for_token(
        &state,
        &token,
        session,
        None,
        Default::default(),
    ));
    let installed = state.session_epoch();
    assert_eq!(installed.core_instance_id, initial.core_instance_id);
    assert_eq!(installed.vault_epoch, 1);

    // A superseded clear must not bump the epoch.
    state.generation_source.bump();
    assert!(!super::clear_session_if_current(&state, &token));
    assert_eq!(state.session_epoch().vault_epoch, 1);

    let current = state.generation_token();
    assert!(super::clear_session_if_current(&state, &current));
    let cleared = state.session_epoch();
    assert_eq!(cleared.core_instance_id, initial.core_instance_id);
    assert_eq!(cleared.vault_epoch, 2);
}

#[test]
fn clear_vault_drops_session_advances_epoch_cancels_and_announces_null() {
    let state = AppState::default();
    let token = state.generation_token();
    let session = Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault"),
        token.clone(),
    ));
    *state.session.write() = Some(Arc::clone(&session));
    state.load_vault_settings_cache(std::collections::HashMap::from([(
        "attachmentFolderPath".to_string(),
        serde_json::json!("_attachments"),
    )]));
    let before = state.session_epoch();
    let _ = crate::events::take_lifecycle_notices();

    super::clear_vault(&state).expect("clear_vault");

    assert!(state.session().is_err(), "no vault remains active");
    assert!(
        session
            .is_cancelled
            .load(std::sync::atomic::Ordering::Relaxed),
        "the closed session must be cancelled"
    );
    assert!(state.vault_settings.read().is_empty());
    let after = state.session_epoch();
    assert_eq!(after.core_instance_id, before.core_instance_id);
    assert_eq!(after.vault_epoch, before.vault_epoch + 1);
    assert_eq!(
        state.current_generation(),
        token.id() + 1,
        "clear_vault bumps the generation so in-flight lanes are superseded"
    );
    let notices = crate::events::take_lifecycle_notices();
    assert!(
        notices
            .iter()
            .any(|notice| notice["kind"] == "active-vault" && notice["path"].is_null()),
        "clear_vault must announce active-vault(null): {notices:?}"
    );
}

#[test]
fn failed_set_vault_keeps_the_session_and_epoch() {
    let state = AppState::default();
    let token = state.generation_token();
    let session = Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault"),
        token,
    ));
    *state.session.write() = Some(Arc::clone(&session));
    let before = state.session_epoch();

    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let result = rt.block_on(super::set_vault::set_vault(
        "/definitely/not/a/real/basalt-vault-dir".into(),
        &state,
    ));
    assert!(result.is_err(), "a missing directory must fail the switch");
    assert!(Arc::ptr_eq(&state.session().unwrap(), &session));
    assert_eq!(
        state.session_epoch(),
        before,
        "a failed set_vault must not clear or advance the session epoch"
    );
}

#[test]
fn set_vault_populates_real_phase_timings() {
    struct EnvRestore {
        data: Option<std::ffi::OsString>,
        cache: Option<std::ffi::OsString>,
    }
    impl Drop for EnvRestore {
        fn drop(&mut self) {
            // SAFETY: guarded by GLOBAL_SESSION_TEST_LOCK for the duration of
            // this test; restore the previous values before releasing it.
            unsafe {
                match self.data.take() {
                    Some(value) => std::env::set_var("XDG_DATA_HOME", value),
                    None => std::env::remove_var("XDG_DATA_HOME"),
                }
                match self.cache.take() {
                    Some(value) => std::env::set_var("XDG_CACHE_HOME", value),
                    None => std::env::remove_var("XDG_CACHE_HOME"),
                }
            }
        }
    }

    let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let data_root = tempfile::tempdir().expect("data root");
    let cache_root = tempfile::tempdir().expect("cache root");
    let vault_root = tempfile::tempdir().expect("vault root");
    let env_restore = EnvRestore {
        data: std::env::var_os("XDG_DATA_HOME"),
        cache: std::env::var_os("XDG_CACHE_HOME"),
    };
    // SAFETY: serialized by GLOBAL_SESSION_TEST_LOCK; restored on drop.
    unsafe {
        std::env::set_var("XDG_DATA_HOME", data_root.path());
        std::env::set_var("XDG_CACHE_HOME", cache_root.path());
    }

    let state = AppState::default();
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let result = rt
        .block_on(super::set_vault::set_vault(
            vault_root.path().to_string_lossy().to_string(),
            &state,
        ))
        .expect("set_vault");
    assert_eq!(result.status, "cold_boot");
    assert!(
        !result.timings.is_empty(),
        "set_vault must populate BootResult.timings"
    );
    for key in [
        "rust:cache_presence",
        "rust:workspace_db_open",
        "rust:session_install",
        "rust:watcher_setup",
        "rust:plugins_boot",
        "rust:warm_cache_load",
        "rust:theme_bundle",
        "rust:tree_scan",
        "rust:load_workspace",
        "rust:boot_total",
    ] {
        assert!(
            result.timings.contains_key(key),
            "missing phase timing {key}: {:?}",
            result.timings
        );
    }
    assert!(
        result.timings["rust:workspace_db_open"] > 0,
        "workspace DB open must record real elapsed time: {:?}",
        result.timings
    );
    assert!(
        result.timings["rust:boot_total"] > 0,
        "vault switch total must record real elapsed time: {:?}",
        result.timings
    );
    assert_eq!(
        result.timings.get("tree_rows_omitted"),
        Some(&0),
        "slim stamps the tree row count alongside real timings"
    );
    let _ = super::clear_vault(&state);
    drop(env_restore);
}

#[test]
fn stale_generation_session_swap_is_rejected() {
    let state = AppState::default();
    let old_token = state.generation_token();
    let old_session = Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault-old"),
        old_token.clone(),
    ));
    *state.session.write() = Some(Arc::clone(&old_session));

    // A newer generation claims the counter while this lane still holds the
    // old token — the swap must lose, and it must not publish its settings.
    state.load_vault_settings_cache(std::collections::HashMap::from([(
        "attachmentFolderPath".to_string(),
        serde_json::json!("_current"),
    )]));
    state.generation_source.bump();
    let new_session = Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault-new"),
        old_token.clone(),
    ));
    assert!(!super::install_session_for_token(
        &state,
        &old_token,
        new_session,
        None,
        std::collections::HashMap::from([(
            "attachmentFolderPath".to_string(),
            serde_json::json!("_stale"),
        )]),
    ));

    let installed = state.session().expect("a session stays installed");
    assert!(
        Arc::ptr_eq(&installed, &old_session),
        "stale swap must leave the old session in place"
    );
    assert_eq!(
        state
            .vault_settings
            .read()
            .get("attachmentFolderPath")
            .cloned(),
        Some(serde_json::json!("_current")),
        "a superseded lane must not publish its vault settings"
    );
}

#[test]
fn current_generation_install_publishes_session_and_settings_together() {
    let state = AppState::default();
    let token = state.generation_token();
    let session = Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault"),
        token.clone(),
    ));

    assert!(super::install_session_for_token(
        &state,
        &token,
        session,
        None,
        std::collections::HashMap::from([(
            "attachmentFolderPath".to_string(),
            serde_json::json!("_attachments"),
        )]),
    ));
    assert!(state.session().is_ok(), "the new session is installed");
    assert_eq!(
        state
            .vault_settings
            .read()
            .get("attachmentFolderPath")
            .cloned(),
        Some(serde_json::json!("_attachments"))
    );
}

#[test]
fn superseded_switch_does_not_cancel_the_live_session() {
    let state = AppState::default();
    let token = state.generation_token();
    let previous = Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault-a"),
        token.clone(),
    ));
    *state.session.write() = Some(Arc::clone(&previous));

    state.generation_source.bump();
    let new_session = Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault-b"),
        token.clone(),
    ));
    assert!(!super::install_session_for_token(
        &state,
        &token,
        new_session,
        Some(Arc::clone(&previous)),
        Default::default(),
    ));

    assert!(
        !previous
            .is_cancelled
            .load(std::sync::atomic::Ordering::Relaxed),
        "a losing switch must not cancel the surviving session"
    );
    assert!(Arc::ptr_eq(&state.session().unwrap(), &previous));
}

#[test]
fn winning_switch_cancels_the_session_it_replaced() {
    let state = AppState::default();
    let token = state.generation_token();
    let previous = Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault-a"),
        token.clone(),
    ));
    *state.session.write() = Some(Arc::clone(&previous));

    let new_session = Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault-b"),
        token.clone(),
    ));
    assert!(super::install_session_for_token(
        &state,
        &token,
        new_session,
        Some(Arc::clone(&previous)),
        Default::default(),
    ));

    assert!(
        previous
            .is_cancelled
            .load(std::sync::atomic::Ordering::Relaxed),
        "the replaced session's watcher must be disarmed"
    );
    assert_eq!(
        state.session().unwrap().path,
        std::path::PathBuf::from("/vault-b")
    );
}

#[test]
fn stale_generation_never_clears_the_installed_session() {
    let state = AppState::default();
    let token = state.generation_token();
    let session = Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault"),
        token.clone(),
    ));
    *state.session.write() = Some(Arc::clone(&session));

    state.generation_source.bump();
    assert!(!super::clear_session_if_current(&state, &token));

    let installed = state.session().expect("the session stays installed");
    assert!(Arc::ptr_eq(&installed, &session));
}

#[test]
fn current_generation_clears_the_session_and_its_settings_cache() {
    let state = AppState::default();
    let token = state.generation_token();
    *state.session.write() = Some(Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault"),
        token.clone(),
    )));
    state.load_vault_settings_cache(std::collections::HashMap::from([(
        "attachmentFolderPath".to_string(),
        serde_json::json!("_attachments"),
    )]));

    assert!(super::clear_session_if_current(&state, &token));
    assert!(state.session().is_err(), "no vault remains active");
    assert!(
        state.vault_settings.read().is_empty(),
        "stale vault-tier settings must not outlive the session"
    );
}

#[test]
fn vault_switch_invalidates_session_and_cancels_workers() {
    let state = AppState::default();
    let token_a = state.generation_token();
    let session_a = std::sync::Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault-a"),
        token_a.clone(),
    ));
    *state.session.write() = Some(session_a.clone());

    let index_token_a = session_a.indexing_source.token();
    assert!(index_token_a.is_current());
    assert!(session_a.token.is_current());

    // Vault switch occurs: cancels old session and bumps global generation
    session_a.cancel();
    let token_b = state.generation_source.bump();
    let session_b = std::sync::Arc::new(crate::core::session::VaultSession::new(
        std::path::PathBuf::from("/vault-b"),
        token_b.clone(),
    ));
    *state.session.write() = Some(session_b.clone());

    // Old session is cancelled and its token is stale
    assert!(session_a
        .is_cancelled
        .load(std::sync::atomic::Ordering::Relaxed));
    assert!(session_a.token.is_stale());
    assert!(session_b.token.is_current());
}
