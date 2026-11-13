# ADR-083: Obsidian Configuration Import — Rust-Owned, Scope-Correct, After Settle

**Decision (TL;DR):** A pure crate `crates/basalt-onboarding` translates a vault's `.obsidian/` configuration into a validated **plan**; four thin commands in `commands/onboarding.rs` apply it to the settings tier that owns each key. Settings are **two-tier per ADR-030 §6**: app-level in `config.json`, per-vault in a new **`vault_settings` table inside `WorkspaceDb`** (not a JSON sidecar — ADR-056 already moved per-vault state to redb), with `DEFAULTS ⊕ app ⊕ vault` merged at init and `scope` declared per setting in the ADR-030 registry. Import runs only after the vault settles, surfaces as one Apply/Not-now toast, and never writes `.obsidian/` or a note.

**Status:** Accepted (2026-10-22). Implements ADR-030 §6 (Tier 2 vault settings), which was specified in 2026 but never built; its storage backend is amended per ADR-056.
**Date:** 2026-10-22
**Extends:** ADR-029 (core plugins), ADR-030 (settings registry), ADR-038 (two-tier boot), ADR-054 (boot-stage readiness), ADR-056 (WorkspaceDb), ADR-057 (vault-relative identity), ADR-067 (in-memory config cache), ADR-082 (path/OS seams)
**Sources:** Obsidian (vault-scoped `.obsidian/` config + a small app-level store outside vaults), VS Code (User settings ⊕ Workspace settings — same key space, workspace wins)

---

## 1. Context

Basalt natively implements almost everything an Obsidian user's configuration describes. A user arriving with an existing vault therefore starts from Basalt defaults that contradict choices made years ago.

Three structural facts decide the design:

1. **Obsidian's config is vault-scoped; Basalt's is not.** `.obsidian/app.json`, `appearance.json`, `daily-notes.json`, `templates.json`, `graph.json`, `core-plugins.json` all live inside the vault. Basalt keeps every setting in one global map — `AppConfig.settings` (`core/config.rs`), read pre-paint by `theme_from_disk()`, written by `set_setting`. `WorkspaceSnapshot` (`crates/basalt-types/src/workspace.rs`) holds layout/recent state and has **no settings field**. So "this vault's attachment folder" has no destination today.
2. **Settings are load-bearing, not cosmetic.** Rust reads them directly: `assets/save/pipeline.rs` (attachment destination), `assets/reorganize.rs`, `notes/rename_attachments.rs`, `templates/mod.rs` (template listing). A value applied from one vault changes file placement in every other vault.
3. **Persistence is Rust.** `AppState.config: RwLock<AppConfig>` is the in-memory authority (ADR-067). Applying N settings through `set_setting` costs N full `AppConfig` clones plus N whole-file writes — a ~40-key import cannot be a TS loop.

Obsidian itself is two-tier, not vault-only: `%APPDATA%/obsidian/obsidian.json` carries the vault registry and window state outside any vault. The missing primitive in Basalt is the *vault tier*, not a move of everything into the vault.

Boot remains sacred: <800 ms TTI, so no modal and nothing new on the boot path — appearance stays app-level, so the pre-paint read is the same `config.json` read it is today.

## 2. Decision

### 2.1 Settings live in two tiers (prerequisite, built first)

ADR-030 §6 already partitions settings into Tier 1 (global `config.json`), Tier 2 (per-vault), Tier 3 (plugin-private), and names Tier 2's contents: template folder, daily-notes format, attachment folder, enabled core plugins. That partition stands. What ADR-030 got wrong is the **medium** — it named `.basalt/settings.json`, written before ADR-056 moved per-vault state to redb. Its storage column is therefore amended: Tier 2 is a table, not a file.

```
effective = DEFAULTS (TS) ⊕ app-level (config.json) ⊕ vault tier (WorkspaceDb::vault_settings)
```

- **App-level** stays in `config.json`: vault registry, `last_vault`, `language`, `autoUpdates`, `earlyAccess`, `theme`, `accentColor`, `fontSize`, and the font families. Appearance is app-level because ADR-030 §6 classifies it there ("UI theme, accent color, font size") — which also keeps the pre-paint theme read exactly as it is today.
- **Vault tier** is new: a dedicated `vault_settings` table in `WorkspaceDb` (`.basalt/workspace.redb`), same key space as the app tier. Normal setting writes use one-key transactions; importer batches use one transaction for all imported vault settings. Portable with the vault, ACID, and never silently recreated — the same ownership argument ADR-056 makes for workspace state.
- **Schema:** `WORKSPACE_DB_VERSION` 1 → 2. `initialize_schema` currently rejects any other version, so the migration must accept v1, create the `vault_settings` table, and write v2 — otherwise every existing vault stops opening.
- **Scope is explicit and mirrored.** Rust `SettingScope` owns the IPC routing and importer target; the TypeScript `APP_SCOPED_SETTING_KEYS` mirrors that mapping for the settings UI. A parity test protects the import-target scopes.
- **Merge at init:** `initSettings()` takes `global` + `vault` maps and merges over `DEFAULTS` in that order. `set_setting` writes the tier its key declares; changing scope is a data change, not a code change in callers.
- **Pre-paint theme is unchanged.** `theme_from_disk()` keeps reading `config.json`. A vault-scoped theme would put a redb open on the splash path; that is a separate decision to be measured, not a side effect of this one.
- **Why not `WorkspaceSnapshot`:** `save_workspace_snapshot(snapshot)` sends the whole struct from the frontend and every field carries `#[serde(default)]`. A `settings` field there would be defaulted away by any snapshot the frontend constructs without it, and `save_snapshot` overwrites the `live` row wholesale — moving a tab could wipe vault settings. A separate table has single-key writes and no wholesale overwrite.
- **Why not a `.basalt/settings.json`:** a second per-vault store outside redb contradicts ADR-056's own rationale (crash safety, atomic writes, no read-modify-write truncation) and splits per-vault state across two durability models.

Follow-up (not this ADR): `save_workspace_snapshot` accepting a partial patch instead of a whole struct. Recorded as a known smell; the vault tier is deliberately independent of it.

### 2.2 One module, Rust engine + thin commands

- **`crates/basalt-onboarding`** — pure: no host, no `AppState`, no filesystem. Input: a capped byte map of the `.obsidian/` files. Output: a validated plan.
- **`commands/onboarding.rs`** — the only seam that reads the vault, touches `AppState.config` or the `vault_settings` table, or writes the import record. Thin host command over `*_impl(&AppState, …)` (rust.md §11.5).
- **`features/onboarding/`** — settle gate, toast, palette commands, summary.
- **`shared/`** — the one cross-feature step: merge the returned `applied` map into the settings store.

`basalt-parser` is not involved: `.obsidian/` is serde_json over kilobyte files, not markdown scanning.

### 2.3 File structure — one job per file

```
crates/basalt-onboarding/src/
├── lib.rs        # pub mod + pub use only
├── files.rs      # OBSIDIAN_FILES, 1 MiB cap
├── types.rs      # ObsidianFiles, Plan, PlanEntry, Outcome, Target { AppSetting, VaultSetting }
├── validate.rs   # per-key declared values (2.6)
├── plan.rs       # plan_import(files, is_default, scope_of) -> Plan
└── sources/      # appearance, app, attachments, daily_notes, templates, core_plugins

crates/basalt-napi/src/commands/onboarding.rs   # read seam + 4 commands + *_impl
apps/desktop/src/renderer/features/onboarding/               # hook, toast, palette commands, summary
crates/basalt-napi/src/core/workspace.rs        # + vault_settings table (schema v2, migration from v1)
crates/basalt-napi/src/core/vault_settings.rs   # typed accessor over the table (read/write per key)
crates/basalt-napi/src/core/config.rs           # + app-tier precedence helper
```

Adding a source = one `sources/` file + one `OBSIDIAN_FILES` entry. `plan.rs`, the commands, and the toast never grow.

### 2.4 Timing: after settle, pulled by the UI

1. Frontend invokes `plan_obsidian_import` when stage is `ready` **and** (`BootResult.indexing == false` or `vault://indexing-complete` for the current generation).
2. No probe before that point; a missing `.obsidian/` returns `NothingToImport` after one `is_dir`.
3. A generation bump (vault switch, ADR-064) drops the pending plan and re-plans for the new root.
4. Rust never opens UI. Push events from `publish_ready` were rejected: they would need a cached plan and a readiness handshake for microseconds of work.

### 2.5 Interaction: one toast, no wizard

**Apply** writes the plan and confirms counts; **Not now** writes nothing and yields only to the palette (`onboarding:import-obsidian`); **Don't ask for this vault again** is persisted immediately.

Dismissal and the applied record live in `WorkspaceDb` under `onboarding.obsidianImport` (`{ dismissed: bool, applied_keys, applied_at }`). It is vault metadata, not a setting, and is never read pre-paint, so redb is the right home. `save_workspace`/`replace` (the wholesale values-table path) is not invoked from the frontend, so the key is not clobbered.

### 2.6 Scope mapping

Every entry carries a scope. `AppSetting` → `config.json`; `VaultSetting` → `WorkspaceDb::vault_settings`.

**Vault-scoped (the reason this ADR exists):**

| Obsidian source | Basalt key | Decode |
|---|---|---|
| `app.json` → `attachmentFolderPath` | `attachmentFolder` + `attachmentOrganization` | decode, not copy (§2.7) |
| `app.json` → `useMarkdownLinks` | `newLinkFormat` | `true` → `markdown`, `false` → `wikilink` |
| `app.json` → `newFileLocation` + `newFileFolderPath` | `defaultNoteLocation` (+ folder path once that setting exists) | `root` → `vault-root`, `current` → `same-folder`; `folder` requires a destination-path setting that does not exist yet → skip with reason |
| `app.json` → `readableLineLength`, `strictLineBreaks`, `showLineNumber`, `foldHeading`, `autoPairBrackets`, `vimMode` | same-named keys (`showLineNumber` → `showLineNumbers`) | booleans |
| `app.json` → `useTab` + `tabSize` | `tabSize` | `useTab` → `"tab"`, else number → `"2"`/`"4"`, else skip — **target is a string union** |
| `app.json` → `defaultViewMode` | `defaultViewMode` | `source` → `live-preview`, `preview` → `reading` |
| `daily-notes.json` → `folder`, `format`, `template` | `dailyNotesFolder`, `dailyNoteDateFormat`, `dailyNoteTemplate` | moment tokens are identical in both products |
| `templates.json` → `folder` | `templateFolder` | folder only |
| `core-plugins.json` | native leaf visibility | ids Basalt implements |

**App-scoped (ADR-030 §6 classifies these as Tier 1):**

| Obsidian source | Basalt key | Decode |
|---|---|---|
| `appearance.json` → `theme` | `theme` | `obsidian` → `dark`, `moonstone` → `light`, else skip |
| `appearance.json` → `accentColor`, `baseFontSize` | `accentColor`, `fontSize` | hex-normalise; clamp 12–24 |
| `appearance.json` → `*FontFamily` | `fontFamily`, `textFontFamily`, `monospaceFontFamily` | first family only, must exist in `get_system_fonts()` |

Appearance is app-level in Basalt even though Obsidian scopes it per vault: ADR-030 §6 lists "UI theme, accent color, font size" under Tier 1, and a vault-scoped theme would force a redb open onto the pre-paint splash path. This is a deliberate deviation, recorded here rather than hidden in the importer.

**Rejected field — `newLinkFormat` (Obsidian's):** it is a *path* style (`shortest`/`relative`/`absolute`), while Basalt's `newLinkFormat` is link *style* (`wikilink`/`markdown`). Copying it writes a value link generation cannot consume, i.e. malformed links written into notes. Link style comes from `useMarkdownLinks`.

**Deferred:** graph (`graph_states` is per-view state written by the frontend; defaults belong in a future settings key, not a snapshot write), hotkeys (overrides live in `localStorage`), theme ports (`cssTheme` → bundled port matching), plugin `data.json` for kanban/dataview/excalidraw/calendar, `types.json`, CSS snippets, and bookmarks (`load_bookmarks` already reads `.obsidian/bookmarks.json` live). Each needs its own decision; none is a mapping row.

### 2.7 Attachments are a decode, not a copy

| `attachmentFolderPath` | `attachmentFolder` | `attachmentOrganization` |
|---|---|---|
| `""` (vault root) | `""` | `vault_root` |
| `"./"` (same folder as note) | `""` | `same_folder` |
| `"./assets"` (subfolder under note's folder) | `assets` | `subfolder` |
| `"assets"` (specified folder) | `assets` | `flat` |

Anything mixing `$currentFolder` with a subfolder Basalt cannot express applies the folder, falls back to `flat`, and is reported lossy.

### 2.8 Validation is a first-class requirement

Every entry passes `validate_target(key, value)` before entering a plan: key must be in `IMPORT_KEYS`; value must be in the target's declared set/type. Out-of-vocabulary values are `Skip(InvalidValue)`, never written. The declared sets are a Rust table mirrored from `settings-data.ts` unions and `specs/*.ts` options, with a vitest asserting equality. This makes the `newLinkFormat`-class bug structurally impossible, not review-dependent.

### 2.9 Applying is non-destructive and single-write per tier

- **Only default keys are written.** A key is applied when its effective value is untouched: absent from the vault tier, and absent from the app tier. Absence means default because `initSettings` merges stored values over `DEFAULTS` and `set_setting` only inserts written keys.
- **One write per tier touched.** App tier: insert under the config lock, clone, flush outside the lock (ADR-067 discipline). Vault tier: one `vault_settings` transaction for the whole batch.
- **Revert is deletion** of the recorded keys in the tier that received them — deleting restores the default exactly, since the plan never overwrites a non-default value.
- **Ordering:** write the `WorkspaceDb` record before committing values, roll the record back if the flush fails. A crash in between leaves a record for unwritten keys (revert deletes nothing — harmless); the reverse could double-apply.

### 2.10 `.obsidian/` is untrusted input

Read-only; confined to canonical vault root + `.obsidian/<name>` checked with `ensure_inside_vault` (`commands/common.rs`), **not** `resolve_vault_path` (it has a `.md` fallback and is for note paths). Per-file 1 MiB cap, unknown keys ignored, wrong types treated as absent; a malformed file degrades that group only. Nothing read is executed, injected as CSS, or echoed as HTML. `.obsidian/` is never watched.

### 2.11 State contract

```rust
#[serde(tag = "state", rename_all = "snake_case")]
pub enum ObsidianImportStatus {
    Pending { plan: PlanReport },
    Applied  { applied_at: u64, keys: usize },
    Dismissed,
    NothingToImport,
}
pub async fn plan_obsidian_import(
    state: State<'_, AppState>,
    force: bool,
) -> AppResult<ObsidianImportStatus>;
```

Fixed check order: no vault / no `.obsidian/` → `NothingToImport`; record dismissed → `Dismissed`; record applied → `Applied`; else build → `Pending`/`NothingToImport`. `force = true` (palette) skips the two record arms. One call answers state and plan, so no cached boolean can go stale.

### 2.12 Tests

| Layer | Assertion |
|---|---|
| crate unit | every mapping row, both decode branches, `unknown → Skip`, malformed JSON, size cap, missing file |
| crate unit | `validate_target` rejects the complement of each declared set |
| crate unit | regression lock: Obsidian `newLinkFormat` never produces a target; attachments decode table |
| parity (vitest) | Rust `IMPORT_KEYS`/sets == `settings-data.ts` keys and unions; scope table matches `SettingItemSpec.scope` |
| settings tier | merge order `DEFAULTS ⊕ app ⊕ vault`; write routing by scope; vault tier survives restart; v1 → v2 schema migration opens existing vaults; pre-paint theme still reads `config.json`; snapshot save does not touch `vault_settings` |
| command | one flush per tier; default-only writes; revert restores defaults per tier; `.obsidian/` bytes unchanged; symlinked `.obsidian/` refused |
| state | `Dismissed`/`Applied` produce no toast; `force` bypasses; crash ordering cannot double-apply |

## 3. What does NOT change

- **Boot path.** Appearance stays app-level, so pre-paint theming is unchanged.
- **The vault.** No note created, moved, renamed, or rewritten; a new `attachmentFolder` affects future attachments only.
- **`.obsidian/`.** Byte-identical before and after.
- **`basalt-parser`.** No JSON added to a markdown crate.
- **`save_workspace_snapshot`.** Untouched; settings are deliberately outside `WorkspaceSnapshot` (2.1). Making that command take a partial patch is a follow-up.
- **Write choke-point (ADR-063).** Notes/assets only; settings flush through their own store.

## 4. Consequences and risks

- **Two stores, one key space.** Scope drift would send a key to the wrong tier. Rust `SettingScope` is authoritative; its mapping is mirrored in TypeScript for display and checked against import targets in tests.
- **Two tiers, one schema version bump.** `WorkspaceDb` v1 → v2 must migrate in place; a rejected version means existing vaults stop opening, so the migration is part of the first slice, not a follow-up.
- **Settings UI must show scope**, or users will not understand why a change followed (or did not follow) them across vaults.
- **Migration:** existing `config.json` values become app-level values for every vault. No vault tier values exist yet, so behaviour is unchanged; a user-level "copy app-level to this vault" action is not included.
- **Deferred rows become cheap later** because the scope mechanism exists; they are still decisions, not backlog items.
- **Silent-ish by design:** nothing is previewed, so a wrong decode is felt later. Mitigations: default-only writes, exact revert, per-key summary.

## 5. Alternatives considered

| Alternative | Why rejected |
|---|---|
| Keep settings global; import only app-level fields | Leaves Obsidian's vault-specific preferences without a Basalt destination and would make those values bleed across vaults. Basalt appearance remains app-level by ADR-030 §6 despite Obsidian's per-vault appearance files. |
| Put settings in `WorkspaceSnapshot` | Whole-struct writes from the frontend plus `#[serde(default)]` would default them away and overwrite `live` wholesale. |
| Vault settings in a `.basalt/settings.json` sidecar (ADR-030's original medium) | A second durability model for per-vault state next to redb (ADR-056); superseded by the `vault_settings` table. |
| Move all settings into the vault | App-level state (vault registry, `last_vault`, language, pre-vault splash theme) exists before any vault. Obsidian also keeps an app-level store. |
| TS-side translation with per-key `set_setting` | N config clones + N whole-file writes, no atomic apply, duplicated path seam, stale pre-paint theme. |
| Translation inside `basalt-parser` | Wrong domain: markdown/frontmatter/DQL scanner, no JSON, no hot path. |
| First-run wizard with per-group preview | Stalls exactly when the user measures speed. Kept as an opt-in palette command. |
| Apply automatically without the toast | Config is user intent; silently changing attachment/link behaviour is worse than defaults. |
