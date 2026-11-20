# Guardrail 3: Cold-Boot End-to-End Deadlock Integration Test (Future Scope)

> **Status:** Planned / Future Scope  
> **Target Subsystem:** `crates/basalt-napi/tests/`  
> **Class of Defect:** Asynchronous lock-order inversion & self-deadlock in background indexing pipelines.

---

## 1. Why This Guardrail Is Needed

### The Blind Spot
Basalt maintains extensive test coverage across unit tests (1,600+ Vitest tests, 68+ search crate tests). However, the deadlock in `start_fused_indexing` escaped detection because:
1. **Unit tests use in-memory fixtures:** `crates/basalt-search` tests run against `Index::create_in_ram`, bypassing background threadpools and `AppState` session management.
2. **Frontend tests mock the platform seam:** Vitest tests in `apps/desktop` mock `@workspace/platform` for `invoke("set_vault")` and `invoke("boot")`.
3. **Daily developer runs use warm cache:** Development sessions operate in **Mode 1 (Warm Boot)**, reading cached notes from `redb` in <20ms and running `start_background_mtime_sync`.
4. **Mode 2 (Cold Boot) only runs on fresh vaults:** The `start_fused_indexing` pathway is only reached on a brand new vault or immediately after running `./scripts/platform/clear-cache.sh`.

If an un-scoped write lock or lock cycle is introduced into `start_fused_indexing`, the application silently deadlocks on note 0 during cold indexing.

---

## 2. Proposed Architecture for the Test

A dedicated integration test under `crates/basalt-napi/tests/cold_boot_indexing.rs` should exercise the exact cold-boot indexing pipeline under a hard timeout.

### Key Requirements
1. **Isolated Temp Vault:** Create a `tempfile::tempdir()` populated with 100 markdown files (with frontmatter, wikilinks, and mixed casing).
2. **Empty Cache Sandbox:** Set `XDG_CACHE_HOME` or the custom cache directory to an isolated temp path to guarantee Mode 2 cold boot.
3. **Time-Bounded Execution (`tokio::time::timeout`):**
   Wrap the indexing execution in a 5-second deadline. If any thread deadlocks on `RwLock::write` or blocks on Rayon work queues, the test fails immediately with a timeout error rather than hanging CI indefinitely.
4. **Event Completion Verification:**
   Listen for the `vault://indexing-complete` event and verify that:
   - `total == 100`
   - `indexed == 100`
   - All 100 documents are queryable via `search_content`.

---

## 3. Reference Implementation Blueprint

```rust
#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;
    use std::time::Duration;
    use tempfile::tempdir;
    use tokio::time::timeout;

    #[tokio::test]
    async fn test_cold_boot_indexing_completes_without_deadlock() {
        let temp_vault = tempdir().expect("create temp vault");
        let vault_path = temp_vault.path();

        // 1. Generate 100 notes with representative markdown content
        for i in 0..100 {
            let note_path = vault_path.join(format!("note_{i}.md"));
            fs::write(
                &note_path,
                format!(
                    "---\ntitle: Note {i}\ntags: [test, performance]\n---\n# Note {i}\nBody content with mixed identifiers like FastApi and RwLock."
                ),
            )
            .expect("write test note");
        }

        // 2. Set up isolated test app state and session
        let token_source = basalt_types::GenerationSource::new(1);
        let token = token_source.token();
        let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
            vault_path.to_path_buf(),
            token.clone(),
        ));

        let paths: Vec<String> = (0..100).map(|i| format!("note_{i}.md")).collect();
        let search_arc = std::sync::Arc::clone(&session.search);

        // 3. Run cold fused indexing under a 5-second timeout
        let index_result = timeout(Duration::from_secs(5), async {
            // Emulate start_fused_indexing with progress tracking
            let (tx, mut rx) = tokio::sync::mpsc::channel(100);

            let feed_handle = std::thread::spawn({
                let paths = paths.clone();
                let search_arc = search_arc.clone();
                let session_token = token.clone();
                let is_cancelled = session.is_cancelled.clone();
                let vault_root = vault_path.to_path_buf();

                move || {
                    crate::core::indexing::feed_tantivy(
                        &paths,
                        &search_arc,
                        &token,
                        &session_token,
                        &is_cancelled,
                        // mock emit handler
                        &tx,
                        &vault_root,
                        |_batch| {},
                    );
                }
            });

            feed_handle.join().expect("indexing thread panicked");
        })
        .await;

        // 4. Assert no deadlock occurred
        assert!(
            index_result.is_ok(),
            "Deadlock detected: cold boot indexing timed out after 5 seconds!"
        );

        // 5. Verify index state
        let guard = search_arc.read();
        let search = guard.as_ref().expect("search state must be installed");
        assert_eq!(search.doc_count(), 100);
    }
}
```

---

## 4. Acceptance Criteria for Future Landing
- [ ] Added to `cargo test --test cold_boot_indexing` in CI.
- [ ] Executes in <1.5s on local machines and <3s on CI runners.
- [ ] Intentionally triggers and fails if a deadlock is simulated (e.g., holding `search_arc.write()` before `feed_tantivy`).
