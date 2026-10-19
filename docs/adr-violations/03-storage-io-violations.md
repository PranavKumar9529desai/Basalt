# Storage & I/O ADR Violations

## 1. ADR-063: Atomic Write Choke-Point Contract

**Invariant:**
- All disk file modifications in the vault MUST pass through the atomic write choke-point (`write_coordinator`).
- Pattern: **Register self-write suppression marker** → **atomic temp file write + rename** → **cache/index upsert** → **rollback on failure**.
- Bare `std::fs::write` calls on vault note paths bypass watcher suppression and cause file watcher echo storms and index desynchronization.

### Confirmed Violations

1. **`apps/tauri/src-tauri/src/commands/files.rs:118`**
   - **Code:** `std::fs::write(&abs, written.as_ref().as_bytes())`
   - **Issue:** Direct filesystem write bypassing watcher suppression marker.

2. **`apps/tauri/src-tauri/src/commands/canvas.rs:51, 81`**
   - **Code:** `std::fs::write(&abs, content)`, `std::fs::write(&file_path, &content)`
   - **Issue:** Canvas updates execute direct `fs::write` without self-write echo suppression.

3. **`apps/tauri/src-tauri/src/commands/tasks/mod.rs:414`**
   - **Code:** `std::fs::write(abs, content).map_err(...)`
   - **Issue:** Task toggling writes directly to disk without write choke-point or transaction coordinator.

4. **`apps/tauri/src-tauri/src/commands/notes/tags.rs:126`**
   - **Code:** `std::fs::write(fs_path, content)`
   - **Issue:** Tag modifications write note content directly to disk without choke-point coordination.

5. **`apps/tauri/src-tauri/src/commands/notes/rename_attachments.rs:139`**
   - **Code:** `std::fs::write(&note_fs, &next).map_err(...)`
   - **Issue:** Attachment reference rewriting performs direct `fs::write`.

6. **`apps/tauri/src-tauri/src/commands/folders/rename.rs:186`**
   - **Code:** `std::fs::write(&disk_fs, &next)`
   - **Issue:** Updating wikilinks on folder rename directly invokes `std::fs::write`.

7. **`apps/tauri/src-tauri/src/commands/assets/reorganize.rs:289`**
   - **Code:** `std::fs::write(&note_fs, &next)`
   - **Issue:** Rewriting note links during asset reorganization uses bare `fs::write`.

8. **`apps/tauri/src-tauri/src/core/plugins/ports/vault.rs:108`**
   - **Code:** `std::fs::write(&abs, content)`
   - **Issue:** Plugin vault write adapter writes directly to filesystem without atomic choke-point registration.

---

## 2. ADR-057: Vault-Relative Path Identity

**Invariant:**
- Vault-relative forward-slash `VaultPath` is the sole file identity.
- Absolute paths stay strictly at the OS fs boundary; never canonicalize with bare `std::fs::canonicalize` on Windows (produces `\\?\` UNC prefixes that break indexing).

### Confirmed Violations

1. **`plugins/host/src/host_functions.rs`**
   - Exposes raw absolute paths in plugin guest API rather than vault-relative virtual paths.
