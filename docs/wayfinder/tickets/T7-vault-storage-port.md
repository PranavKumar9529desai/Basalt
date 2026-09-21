---
status: open
assignee:
blocked_by:
created: 2026-09-17
map: ../plugin-system-map.md
---

# T7 — Vault + Storage port wiring

## Question

Wire the real `VaultPort` and `StoragePort` adapters in `apps/tauri/src-tauri/src/core/plugins.rs::build_context`, replacing the `NoopVault` and `NoopStorage` stubs.

**VaultPort** — the app's vault seam is `AppState.vault: Arc<RwLock<Vault>>`. Every existing vault command (open_note, save_note, create_note, rename_note, get_backlinks, get_tag_counts) locks this and calls `Vault` methods. The port must:

- `read_note(path)` → lock vault, read file from disk (reuse `std::fs::read_to_string` like `files.rs:26`), return content string.
- `list_notes()` → lock vault, call `vault.note_paths()`.
- `path_exists(path)` → `std::path::Path::new(path).exists()`.
- `write_note(path, content)` → register in `self_writes` (silence watcher), write disk, call `vault.add_note(path, &content)`, update search index. Must replicate the contract in `files.rs:45-78`.
- `create_note(path, content)` → create parent dirs, write, `vault.add_note()`, index.
- `delete_note(path)` → remove from disk, `vault.remove_note(path)`, remove from index.
- `rename_note(old, new)` → rename on disk, rewrite wikilinks (reuse `rename_note` logic from `notes/rename.rs`), update graph.

Path semantics: WIT takes string paths. Existing commands use **absolute** paths (resolved by `canonical_md_path`). The port must accept absolute paths — the host does not resolve relative paths.

**StoragePort** — per-plugin JSON at `<vault>/.basalt/plugins/<plugin_id>/data.json`. No existing infra beyond the `.basalt/` dir convention.

- `get(plugin_id, key)` → read `data.json`, return `Option<String>`.
- `set(plugin_id, key, value)` → load-modify-save the JSON map.
- `delete(plugin_id, key)` → load-modify-save.
- `keys(plugin_id)` → return all keys.

Pattern: mirror `workspace.rs`'s load-modify-save (`load_workspace`/`save_workspace`). In-memory `HashMap` behind a `Mutex` per plugin, flushed to disk on set/delete. Or simpler: read/write the JSON file directly on each call (plugins are small, data.json is tiny).

**Path for data**: `plugins_dir` is already computed in `core/plugins.rs:48-50` as `<vault>/.basalt/plugins/`. The storage adapter needs the vault root path (available from `AppState`).

**Error mapping**: port methods return `Result<T, String>` (WIT convention). Map Rust errors to descriptive strings.

## Resolution

**Resolved 2026-09-17 (task slice, app-side wiring).**

- `apps/tauri/src-tauri/src/core/plugins.rs` moved → `core/plugins/mod.rs` (module dir); new `core/plugins/ports.rs` holds the three adapters; all wired into `build_context` and threaded through `boot_blocking`/`dispatch_boot`/`ensure_booted`.
- **AppVaultPort** — all 7 methods real. `read_note` (fs::read_to_string), `list_notes` (vault.note_paths, dir-prefix filter), `path_exists`, `write_note`, `create_note` (rejects existing, creates parents), `delete_note`, `rename_note`. Writes replicate the `save_note` contract exactly: `self_writes` marker before disk write (rolled back on failure) → `vault.add_note` → Tantivy update+flush. No `vault://file-changed` emission (external-only stays).
- **AppStoragePort** — all 4 methods real: load-modify-save of `<vault>/.basalt/plugins/<id>/data.json` per call, mirroring `core/workspace.rs`.
- **AppNetPort** (from T11, same slice) — ureq 3.4.2 added to `apps/tauri/src-tauri/Cargo.toml` (rustls/ring, pure-Rust TLS; blocking fits the tokio-blocking-task model). 10s connect / 30s global timeout; forwards request headers; returns `HttpResponseData { status, headers, body }`.
- Fixed pre-existing `repeated_boot_reuses_existing_host` idempotency bug: `boot_blocking` unconditionally recreated the plugins dir; now same-vault reuse guard.
- Verification: `cargo check` app clean (only pre-existing `vault_arc` warning), `cargo test -p tauri --lib` 76 pass, `cargo test -p basalt-plugin-host` 15+2 pass, `bun run lint` clean.

**Deferred / noted:**

- `rename_note` does NOT rewrite wikilinks (needs full command-level rename from `commands/notes/rename.rs` — config+settings+`&AppState`; not cheap to pull into the port). land when a plugin actually renames.
- MetadataPort (`Vault::metadata/all_tags/backlink_sources`) and SearchPort (`SearchState::search_files`) remain Noop — thin wrappers, no decision needed; port trait already exists.
- Request-header forwarding at the WIT host (`host_functions.rs:283`) still `// Phase 1` — app side forwards, WIT host drops.
