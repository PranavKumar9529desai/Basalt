# ADR-0152: redb WorkspaceDb Persistence Authority, Settings Schema, and Write Lane

- Status: accepted
- Date: 2026-12-24
- Cost claims: no
- Spec: issue #599
- Supersedes (in part): ADR-0134, ADR-0139
- Amends: ADR-0030, ADR-0056, ADR-0063, ADR-0083, ADR-0090, ADR-0143, ADR-0153

## Decision

### One canonical vault persistence authority

`WorkspaceDb` (redb at `.basalt/workspace.redb`) is authoritative for all
per-vault state:

- `vault_settings`, bookmarks, file view state, folder view state, workspace
  snapshot v5 and recovery copies, snippets, tag records, named workspaces,
  onboarding state, theme bundle state, and recovery/web state.

`config.json` remains the only app-tier bootstrap store for host-read app
configuration (known vaults, last vault, app settings) and disposable
GPU/splash mirrors. Vault JSON files are compatibility import/export inputs
only. Existing legacy files are preserved unless a migration explicitly
replaces them; there is no JSON writeback for canonical native state.

No frontend wiring layer resets feature stores by deep import. Vault services
own their reset/disposal hooks, registered on the runtime reset registry and
disposal store.

### Bookmarks

Bookmarks are vault-scoped renderer state backed by a redb `WorkspaceDb` table
that preserves nested groups and opaque display fields and validates
vault-relative paths. Legacy `.obsidian`/`.basalt` bookmark JSON is read once
only when the table is empty; nested groups are preserved, invalid entries are
reported, and source files remain untouched. Errors propagate; no JSON
writeback occurs by default. An Obsidian export remains an explicit future
command.

### Settings schema and scope migration

Rust defines the single canonical `SettingsSchema`: every key has an explicit
app/vault scope and one canonical default, with zero wildcard fallback.
Generated TypeScript (`settings-schema.generated.ts`) supplies keys, scopes,
and defaults to the host settings client, `basalt-napi`, and onboarding. The
hand-maintained TS scope maps, `APP_SCOPED_KEYS`/`VAULT_SCOPED_SETTING_KEYS`
duplication, and onboarding `scope_of()` map are deleted. UI specs retain
labels/descriptions/options and must cover every schema key bidirectionally.

Scope migration is one explicit lossless migration: for every key it computes
the current effective value, writes it to the schema-declared tier, removes
stale wrong-tier values, and reports conflicts. Tests cover every previously
contradictory key and app/vault reopen paths.

Settings are host-owned with per-key signals and `settings:changed`. `set`
applies optimistically and rolls back with a correction signal if persistence
fails; bulk apply is reserved for boot/import.

### Workspace snapshot v5

The workspace snapshot moves to a clean v5 schema with no legacy outer
duplicate fields (`treeExpandedFolders`, recents) and no stale inner
`vaultTree.expandedPaths`/`sortOrder`. `openFolders` and `recentFiles` live in
the validated v5 root; `openFolders` is explorer/workspace presentation state,
`recentFiles` is the recent-note path list, and sort order comes solely from
settings. All v3/v4 migration (including lossless legacy outer `recentFiles`)
lives in one explicit migration module. A corrupt or partial snapshot recovers
to a known-good/default layout without deleting vault files.

### No generic frontend cache layer

Module-global preview, preview-trace, folder-view markdown thumbnail, search
preview parse, drawing transclusion, and editor note-embed caches are deleted,
along with their service-store invalidation hook. Reusable note/file/tree/
search/graph caching stays in Rust Moka/redb/Tantivy. Only small bounded
view-local derived presentation state that cannot live in Rust (for example
CodeMirror thumbnail or editor embed state) may survive when profiling proves
it necessary; it is disposed with the view or vault.

### Write lane

Rust `core/write_lane.rs` exposes `commit`, `commit_batch`, `commit_delete`,
and `commit_rename`, with the existing per-path lock, CAS, atomic write/
rollback, VaultDb/index/search/recovery/body-cache/Base-notification tail.
Every first-party and plugin note mutation routes through the lane. A Rust
check bans raw `std::fs::{write, remove_file, rename}` on vault note paths
outside `write_lane.rs`/`write_choke.rs`, closing the plugin delete/rename
bypass. Plugin WIT/API and plugin-scoped storage remain unchanged.

## Verification

- Rust tests cover settings-schema exhaustiveness, generated TS clean-diff
  (`check:settings-schema` / `check:types`), scope migration and reopen
  (`check:settings-migration`), bookmark legacy import/error propagation,
  snapshot v5 migration/corruption recovery, and write-lane delete/rename
  invariants (body cache, revisions, recovery, Base notifications).
- `scripts/checks/check-settings-contract.mjs` validates the generated schema
  structure on every `bun run lint` run and executes the Rust clean-diff check
  when settings paths change or `SETTINGS_GATE_FORCE=1`.
- `scripts/checks/check-rust-write-lane.mjs` runs in `bun run lint` to ban raw
  `std::fs` note mutations outside the write lane/choke and documented legacy
  exceptions.
- Renderer tests prove vault-scoped services reset and no legacy JSON writeback
  occurs.
- `WorkspaceDb` remains authoritative across reopen and switch scenarios.
