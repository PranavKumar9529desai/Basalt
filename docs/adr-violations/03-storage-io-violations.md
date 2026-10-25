# Storage & I/O ADR Violations

> Audited 2026-10-23 · **re-verified against the tree and the ADR text 2026-10-25**.

## 0. Correction to the original classification

The first pass classified every `std::fs::write` under `commands/` as a bare write
that "bypasses watcher suppression" and therefore violates ADR-063. Two things
are wrong with that:

**1. ADR-063 does not require an atomic temp+rename.** Its Decision section
specifies the four steps literally:

```
1. Register Self-Write Marker   └─ st.self_writes.insert(abs_path)
2. Perform Filesystem I/O       └─ std::fs::write / rename / remove
3. In-Memory Index Synchronization └─ index_upsert / index_remove
4. Failure Rollback             └─ if step 2 fails, remove marker
```

`std::fs::write` **is** the prescribed step 2. The "atomic temp file write +
rename" wording came from this report, not the ADR, and the "atomic" in the title
refers to the marker/rollback protocol being all-or-nothing, not to filesystem
atomicity.

**2. Every cited site implements all four steps.** Each one now registers the
self-write marker *before* touching disk, rolls it back on error, and follows the
write with the vault cache / search index / VaultDb upsert. Three of them changed
since the audit; the other five were misread.

ADR-063 invariant 2 ("ad-hoc mirror structs such as `TaskWriteState` /
`DrawingWriteState` are prohibited") is also satisfied — neither symbol exists in
`apps/tauri/src-tauri/`.

## 1. ADR-063 — Write Choke-Point

| # | Site | Steps 1–4 | Verdict |
|---|---|---|---|
| 1 | `commands/files.rs` | ✅ | **FIXED since audit** — autosave now uses `commands::common::atomic_write_file` (temp + persist, permission-preserving) |
| 2 | `commands/canvas.rs:69`, `:111` | ✅ | **COMPLIANT** — marker + rollback + cache/index upsert |
| 3 | `commands/tasks/mod.rs:409` (`write_and_reindex`) | ✅ | **COMPLIANT** — same four steps, helper named accordingly |
| 4 | `commands/notes/tags.rs:126` | ✅ | **COMPLIANT** — markers registered for the whole changed batch before the write loop, rolled back together |
| 5 | `commands/folders/rename.rs:187` | ✅ | **COMPLIANT** |
| 6 | `core/plugins/ports/vault.rs:108` (`write_note_inner`) | ✅ | **COMPLIANT** — shares the documented order with `write_note` / `create_note` |
| 7 | `commands/notes/rename_attachments.rs` | ✅ | **FIXED since audit** — no direct write; `register_self_writes` + helper |
| 8 | `commands/assets/reorganize.rs` | ✅ | **FIXED since audit** — same |

**8 of 8 closed.** Nothing here needs code changes.

### Residual risk (not a violation)

`std::fs::write` truncates in place, so a crash, `ENOSPC` or a kill between
truncate and completion leaves a note empty or half-written. ADR-063 permits
this. `files.rs` is the only site that closed it, using
`commands::common::atomic_write_file`:

```rust
// atomic_write_file: temp file in the same dir -> write_all -> flush -> persist
// (also copies the existing file's permissions before persist)
```

If crash-safety on note bodies is wanted, the move is an **ADR amendment**
(step 2 → "atomic temp file + rename for note bodies") plus migrating the six
sites above to `atomic_write_file` — not a violation fix. Without that amendment,
changing them is churn.

## 2. ADR-057 — Vault-Relative Path Identity

**Still open.** `plugins/host/src/host_functions.rs` resolves guest-supplied
targets against the filesystem itself (`target.is_absolute()` → hand-rolled
resolution) instead of resolving inside the host port adapter and handing the
guest a `VaultPath`. Absolute paths therefore leak into the plugin guest API,
which is the invariant ADR-057 forbids.

Fix shape: resolve in `core/plugins/ports/` where the canonical vault root already
lives, and return vault-relative paths to the guest.
