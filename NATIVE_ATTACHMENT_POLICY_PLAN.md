# Native attachment policy in Rust

> **Status: refreshed for `da856395`** (`feat(entry): route document opens by content facts`).
> That change added the native entry layer — `EntryFacts`/`DocumentKind`/`sniff_content`
> (`crates/basalt-types/src/entry.rs`), `classify_entry`/`open_in_system`
> (`crates/basalt-napi/src/commands/entry.rs`), the asset leaf (`app-shell/views/AssetView.tsx`,
> `packages/ui/src/components/asset-viewer/`), and the display-side extension table
> `MEDIA_EXTENSION_GROUPS` (`packages/ui/src/lib/media.ts`). It changed **how assets are
> opened**, not how they are saved, placed or indexed: `commands/assets/**`,
> `asset_index/**`, `reorganize.rs` and `rename_attachments.rs` are untouched since
> `88d448fd`, so the anchors below still hold. This plan layers placement/naming/dedup
> on top of that entry layer and does not touch it.

## Context

Pasted/dropped files take one pipeline (`save_attachment_impl`) whose placement is a
7-value enum and whose filename is one of three hardcoded strings; a second copy of
those rules lives in `reorganize_assets_impl`, and rename-following bails unless the
organisation is exactly `by_note`. Pasted images therefore land as `pasted-image.png`,
and the Obsidian *Attachment Management* plugin's `${notepath}/${notename}` +
`IMG-${date}` behaviour can be neither reproduced nor imported. End state: one typed
policy with a `${token}` resolver in Rust, shared by save / copy / reorganize / rename;
an O(1) content-hash lookup for dedup; and a one-time, read-only import of that
plugin's `data.json` at vault open. Opening a saved asset is already solved by the
entry layer (`EntryFacts` → asset leaf), so this plan changes only where the bytes land,
what they are called, and how the index finds duplicates.

Step order: 1 is independent. 2 must precede 3. 3 must precede 4, 5 and 6. 7 is
independent until 6 lands.

## Approach

Design note — one deep module, one seam. Placement knowledge moves behind a single
interface: `AttachmentSettings::for_note` + `resolve(policy, ctx) -> AppResult<Target>`. It is pure
(no clock, no IO, no config reads), so every rule is testable without a vault, and the
four callers (save, copy, reorganize, rename) learn one function instead of four
divergent `match` blocks. The deletion test applies: deleting the legacy `match` blocks
in `pipeline.rs` and `reorganize.rs` and the `by_note` gate in `rename_attachments.rs`
removes duplicated rules, and the complexity reappears in exactly one module.

Module wiring, in `crates/basalt-napi/src/commands/assets/mod.rs`:

```rust
mod naming;
mod policy;
pub(crate) mod obsidian_import;
pub(crate) use naming::{expand, format_date, join_segments, sanitize_segment, type_dir, NamingContext};
pub(crate) use policy::{resolve, AttachmentPolicy, AttachmentSettings, Target};
```

The `pub(crate)` re-exports are what `commands/assets/save/*`,
`commands/assets/reorganize.rs`, `commands/notes/rename_attachments.rs` and
`commands/boot/set_vault.rs` import; nothing outside the `commands` tree sees them.

### Step 1 — content-hash lookup in `AssetIndex` (perf, no behaviour change)

`crates/basalt-vault/src/asset_index/mod.rs`:

- Add field `hash_lookup: HashMap<String, Vec<String>>` directly after `stem_lookup`
  (struct at L31-40), doc comment: `/// MD5 content hash -> candidates (canonical paths), sorted by length then path.`
- `rebuild_indices` (L83): clear and refill it with `insert_candidate` keyed by
  `info.content_hash` when non-empty.
- `upsert` (L112): if an old entry exists and its `content_hash` differs, call
  `remove_candidate` on the old bucket (drop the bucket when it becomes empty), then
  `insert_candidate` the new one. Mirror the existing name/stem handling exactly.
- `remove` (L173): same removal for the hash bucket.
- The `Deserialize` impl (L37-54) constructs `RawIndex` with only `assets`; add
  `hash_lookup: HashMap::new()` to the `Self { … }` literal — `rebuild_indices()`
  fills it. No change to `RawIndex`.
- New methods:
  ```rust
  /// First asset with this content hash, or None.
  pub fn find_by_hash(&self, hash: &str) -> Option<&AssetInfo>;
  /// First asset with this content hash whose parent directory is `dir`
  /// (`""` = vault root). Candidates are already sorted by length then path.
  pub fn find_by_hash_in_dir(&self, hash: &str, dir: &str) -> Option<&AssetInfo>;
  ```
  `find_by_hash_in_dir` compares `Path::new(&a.path).parent()` string-normalised with
  forward slashes against `dir.trim_matches('/')`; a root-level asset (no parent)
  matches `dir == ""`.
- Tests in `crates/basalt-vault/src/asset_index/tests.rs`: upsert then find; remove
  then absent; `upsert` of the same path with a new hash leaves exactly one candidate
  for the new hash and none for the old; `find_by_hash_in_dir` returns the asset in the
  named dir and `None` for a sibling dir; bincode round-trip (`bincode::serialize` →
  `bincode::deserialize::<AssetIndex>`) preserves both new methods.

No caller changes in this step; dedup still uses `all()` until step 3.

### Step 2 — `naming` module (pure, no IO)

New file `crates/basalt-napi/src/commands/assets/naming.rs`; add `mod naming;` beside
`mod infer;` in `crates/basalt-napi/src/commands/assets/mod.rs` (L11-14).

```rust
pub(crate) const DEFAULT_ATTACHMENT_DATE_FORMAT: &str = "YYYYMMDD";

pub(crate) struct NamingContext<'a> {
    /// Vault-relative, forward slashes. `None` = no owning note.
    pub note_path: Option<&'a str>,
    /// Name as delivered, extension optional.
    pub original_name: &'a str,
    /// Resolved extension, no dot.
    pub extension: &'a str,
    pub md5: &'a str,
    /// `attachmentFolder` setting (default `_attachments`).
    pub attachment_folder: &'a str,
    pub now: chrono::DateTime<chrono::Local>,
}

pub(crate) fn expand(template: &str, ctx: &NamingContext, date_format: &str) -> String;
pub(crate) fn format_date(now: chrono::DateTime<chrono::Local>, format: &str) -> String;
pub(crate) fn type_dir(extension: &str) -> &'static str;
pub(crate) fn sanitize_segment(segment: &str) -> String;
pub(crate) fn join_segments(dir_template_expanded: &str) -> String;
```

Token grammar, exactly: a token starts at `${` and ends at the next `}`; the body is
split at the first `:` into `name[:arg]`. Unknown bodies are copied through verbatim
(`${foo}` stays `${foo}`). Lone `$` and `${` without `}` are copied verbatim.
Supported bodies:

| body | value |
|---|---|
| `notepath` | note's directory, forward slashes, `""` at vault root or no note |
| `notename` | note file stem, `""` when no note |
| `parent` | last path segment of `notepath`, `""` at root |
| `originalname` | `strip_ext_from_name(original_name)` from `commands/assets/infer.rs`, then `sanitize_segment` |
| `date` | `format_date(now, date_format)` — the format argument of `expand` |
| `date:FORMAT` | `format_date(now, FORMAT)` |
| `md5` | `ctx.md5` |
| `extension` | `ctx.extension` |
| `filetype` | `type_dir(ctx.extension)` |
| `attachmentfolder` | `ctx.attachment_folder` |

`expand` signature is exactly
`pub(crate) fn expand(template: &str, ctx: &NamingContext, date_format: &str) -> String`.
Bare `${date}` uses `date_format`; `${date:FORMAT}` uses `FORMAT`.
`DEFAULT_DATE_FORMAT` is named `DEFAULT_ATTACHMENT_DATE_FORMAT` to keep it distinct
from the templates module's `DEFAULT_DATE_FORMAT`.

`format_date` supports the moment subset `YYYY YY MM M DD D HH H mm m ss s SSS` and
`[literal]` escapes; every other character is copied through unchanged. It mirrors the
token set already implemented in TypeScript at
`apps/desktop/src/renderer/features/templates/lib/date-format.ts:67`, restricted to the tokens
above (no month/day/week names — filenames only).

`type_dir` must not add a third extension table. Extend the existing classifier in
`crates/basalt-vault/src/asset_index/file_type.rs` (the one `infer_file_type` already
uses, stored on every `AssetInfo.file_type`):

```rust
impl FileType {
    /// `by_type` folder name for this class.
    pub fn dir_name(&self) -> &'static str {
        match self {
            Self::Image => "images",
            Self::Video => "video",
            Self::Audio => "audio",
            Self::Document => "documents",
            Self::Other => "other",
        }
    }
}

/// Classify a bare extension (no dot, any case).
pub fn infer_file_type_by_ext(ext: &str) -> FileType;
```

`infer_file_type(filename)` becomes `infer_file_type_by_ext(lowercased extension)` so
there is one `match`. Then in `naming.rs`:
`pub(crate) fn type_dir(extension: &str) -> &'static str { infer_file_type_by_ext(extension).dir_name() }`.
Delete the local bucket matches at `pipeline.rs:118-124` and `reorganize.rs:48-57`.
Effect on `by_type`/`${filetype}`: the buckets widen to the classifier's set — images gain
`ico`, `tiff`, `tif`, `heic`, `heif`; video gains `flv`, `wmv`; audio gains `wma`, `opus`;
documents gain `ppt`, `pptx`, `txt`, `csv`, `rtf`, `odt` (previously `other`). This is the
intended single source of truth for file classes; do not preserve the narrower lists.

`sanitize_segment`: replace `/ \ : * ? " < > |` and control characters with `-`, trim
leading/trailing spaces and dots, return `"attachment"` when the result is empty.

`join_segments`: split on `/`, drop empty segments, rejoin with `/`; a `..` segment is
returned unchanged so the caller can reject it. Operate on strings, not `std::path::Path`
— vault-relative paths are forward-slash virtual paths on every OS (internal paths never
use native separators), and `Path` would flip separators on Windows.

Tests (in-module `#[cfg(test)]`, fixed `now = Local.with_ymd_and_hms(2026,10,21,13,5,9).unwrap()`):
all ten tokens; `${notepath}/${notename}` on `projects/report.md` → `projects/report`;
same on `report.md` → `report`; `${date:YYYY-MM-DD}` → `2026-10-21`; bare `${date}` with
`date_format = "YYYYMMDD"` → `20261021`; unknown `${nope}` preserved; `a//b/` joins to
`a/b`; sanitize cases (`a/b:c` → `a-b-c`, empty → `attachment`); `type_dir` for five
extensions including an unknown one.

### Step 3 — `policy` module, and the save pipeline on top of it

New file `crates/basalt-napi/src/commands/assets/policy.rs`; add `mod policy;` in
`commands/assets/mod.rs`.

```rust
pub(crate) struct AttachmentPolicy {
    pub path_template: String,
    pub name_template: String,
    pub date_format: String,
}
pub(crate) struct AttachmentSettings {
    pub folder: String,                             // `attachmentFolder`, default `_attachments`
    pub global: AttachmentPolicy,
    pub overrides: Vec<(String, AttachmentPolicy)>, // key = normalised note/folder path
    pub exclude_paths: Vec<String>,                 // normalised folder prefixes
    pub exclude_extensions: Vec<String>,            // lowercase, no dot
    /// Precomputed policy for an excluded extension: global path, original name.
    pub excluded_extension: AttachmentPolicy,
}
impl AttachmentSettings {
    pub(crate) fn from_map(settings: &HashMap<String, serde_json::Value>) -> Self;
    pub(crate) fn for_note(&self, note_path: Option<&str>, extension: &str) -> &AttachmentPolicy;
}
pub(crate) struct Target { pub dir: String, pub stem: String }
pub(crate) fn resolve(policy: &AttachmentPolicy, ctx: &NamingContext) -> AppResult<Target>;
```

`for_note` returns `&self.excluded_extension`, `&self.global`, or the matched
`&self.overrides[i].1` — every variant is precomputed in `from_map`, so no temporary is
returned.

`from_map` reads the existing untyped settings map (same access style as
`pipeline.rs:31-53`) with these keys, all optional:

| key | type | meaning |
|---|---|---|
| `attachmentFolder` | string, default `_attachments` | used by `${attachmentfolder}` and the legacy mapping |
| `attachmentPathTemplate` | string | non-empty wins over the legacy enum |
| `attachmentNameTemplate` | string | non-empty wins over the legacy naming |
| `attachmentDateFormat` | string, default `"YYYYMMDD"` | bare `${date}` |
| `attachmentOverrides` | object `{ "<path>": { pathTemplate?, nameTemplate?, dateFormat? } }` | per-note / per-folder overrides |
| `attachmentExcludePaths` | string[] | folder prefixes that skip overrides |
| `attachmentExcludeExtensions` | string[] | extensions saved under their original name |

Legacy fallback when `attachmentPathTemplate` is empty (old key names unchanged:
`attachmentOrganization`, default `flat`):

| `attachmentOrganization` | `path_template` |
|---|---|
| `flat` (or unknown) | `${attachmentfolder}` |
| `by_note` | `${attachmentfolder}/${notename}` |
| `by_type` | `${attachmentfolder}/${filetype}` |
| `by_date` | `${attachmentfolder}/${date:YYYY-MM}` |
| `vault_root` | `` (empty = vault root) |
| `same_folder` | `${notepath}` |
| `subfolder` | `${notepath}/${attachmentfolder}` |

Legacy fallback when `attachmentNameTemplate` is empty (`attachmentNaming`, default
`{original_name}`):

| `attachmentNaming` | `name_template` |
|---|---|
| `{original_name}` (or unknown) | `${originalname}` |
| `{note_name}-{n}` | `${notename}` |
| `{date}-{original_name}` | `${date:YYYYMMDD}-${originalname}` |

When `attachmentNaming` is `{date}-{original_name}`, force `date_format = "YYYYMMDD"`
(the table above uses an explicit `:FORMAT`, so this is belt-and-braces; do not change
it).

`for_note` precedence, in this order:

1. `extension ∈ exclude_extensions` → `&excluded_extension` (global `path_template` and
   `date_format`, `name_template = "${originalname}"`).
2. `note_path` under any `exclude_paths` prefix (string prefix on the normalised
   note path; an empty entry is dropped at parse time rather than matching everything)
   → `&global`.
3. Exact `note_path` key in `overrides` → that override.
4. Deepest ancestor folder key → that override.
5. `&global`.

Override field semantics: `from_map` merges each override onto the global policy, so an
absent or empty `pathTemplate`/`nameTemplate`/`dateFormat` inherits the global value for
that field. An empty **global** `path_template` means the vault root. There is no
override syntax for "force vault root": use `${notepath}` for "beside the note", or set
the global template and let the override inherit.

Key normalisation for overrides and excludes: strip leading and trailing `/` and `\`,
replace `\` with `/`, lowercase is **not** applied (paths are case-sensitive on Linux).

`resolve`: `dir = join_segments(expand(path_template, ctx, date_format))`, and
`stem = sanitize_segment(expand(name_template, ctx, date_format))`. When `dir` contains
a `..` segment, return
`Err(AppError::Validation(format!("attachment path escapes vault: {path_template}")))`.
Otherwise return `Ok(Target { dir, stem })`. An empty `stem` after sanitisation is
impossible (`sanitize_segment` returns `"attachment"`).

Pipeline rewrite — `crates/basalt-napi/src/commands/assets/save/pipeline.rs`:

Scope boundary: do not route placement or naming through `EntryFacts` /
`classify_entry` (`commands/entry.rs`) — those answer what a file opens as, not where a
paste lands, and they require reading the file that this pipeline has not written yet.

- Delete `attachment_policy` (L31-53) and the two `match` blocks (L87-137 placement,
  L148-161 naming), plus the local type buckets (L118-124).
- New signature (both callers updated):
  ```rust
  pub(crate) fn save_attachment_impl(
      name: &str,
      data: &[u8],
      note_path: Option<&str>,
      settings: &AttachmentSettings,
      vault_root: &Path,
      state: &AppState,
  ) -> AppResult<SaveAttachmentResult>
  ```
- Body order:
  1. `ext` — magic bytes first, name second (existing `infer_ext_from_data` /
     `infer_ext_from_name`), `"bin"` fallback; `original_stem` no longer needed.
  2. `content_hash = compute_md5(data)`.
  3. `policy = settings.for_note(note_path, &ext)`.
  4. `ctx = NamingContext { note_path, original_name: name, extension: &ext, md5: &content_hash, attachment_folder: &settings.folder, now: chrono::Local::now() }`
     — `AttachmentSettings` gains `pub folder: String` for this.
  5. `target = resolve(policy, &ctx)?`; `sub_dir = vault_root.join(&target.dir)`;
     `create_dir_all`.
  6. Dedup **within the target dir**: take `session.vault.read()` (not `write`), call
     `asset_index.find_by_hash_in_dir(&content_hash, &target.dir)`; on a hit return
     `SaveAttachmentResult { path, name: file_name }` and drop the lock. Never hold the
     vault lock across filesystem IO.
  7. Collision loop exactly as today (`final_name = "{stem}.{ext}"`, then `-1`, `-2`,
     …; `exists()` on disk).
  8. `register_self_writes`, `std::fs::write` with `rollback_self_write` on error
     (unchanged), path via `basalt_types::VaultPath::from_fs_path`.
  9. One `session.vault.write()` for `asset_index.upsert(...)` and, when `note_path` is
     `Some`, `register_embeds(note, [path])` (unchanged fields; `width`/`height`
     stay `None`).
- `commands/assets/save/commands.rs`: `save_attachment` (L40) and
  `copy_attachment_from_path` (L97) build
  `let settings = AttachmentSettings::from_map(&state.config.read().settings);` and pass
  `&settings`. `rgba` → PNG re-encode stays in `save_attachment` before the call.
- Existing tests in `save/mod.rs` (L18-264) construct the old three strings: rewrite
  each call to build `AttachmentSettings::from_map` from a `HashMap` with the matching
  legacy keys so the same expected vault paths are asserted (this also covers the
  legacy mapping). Delete the now-unused `super::pipeline::{read_external,
  save_attachment_impl}` re-export line only if the names change.

### Step 4 — `reorganize_assets` on the same policy

`crates/basalt-napi/src/commands/assets/reorganize.rs`:

- Delete the local `get` reads, `type_dir_for` (L48-57), `compute_target_dir`
  (L83-110) and `compute_stem` (L112-155); build
  `let settings = AttachmentSettings::from_map(settings);` once.
- Keep `note_from_embeds` (L59-81) as the owning-note selector.
- Per asset: `ctx` with `note_path = note_from_embeds(...)`, `original_name =
  asset.file_name`, `extension = ext_of(...)`, `md5 = asset.content_hash`,
  `attachment_folder = settings.folder`, and `now`:
  - if the effective `path_template` contains `"${date"`, use `file_mtime_date(
    vault_root.join(&asset.path))` and build
    `Local.with_ymd_and_hms(y, m, d, 0, 0, 0).single().unwrap_or_else(chrono::Local::now)`
    (preserves today's "filed into its mtime month" rule);
  - otherwise `chrono::Local::now()`.
- Resolve with `policy = settings.for_note(ctx.note_path, &ext)`; target dir/stem as
  `resolve(policy, &ctx)?`.
- **Idempotency rule** replacing the deleted `{note_name}-{n}` suffix branch: if the
  current stem equals `target.stem`, or equals `format!("{}-{n}", target.stem)` for an
  all-ASCII-digit `n`, keep the current stem (`target.stem = current_stem`).
- Keep phases unchanged: plan moves with `claimed` set and collision loop, execute
  renames inside one `vault.write()` (single manual command), then
  `rewrite_moved_asset_embeds`.
- `reorganize_tests.rs` must still pass unchanged (legacy settings maps are covered by
  the step-3 fallback). Add one test that sets `attachmentPathTemplate` to
  `${notepath}/${attachmentfolder}` and `attachmentNameTemplate` to `${notename}`, and
  asserts an asset moves from `_attachments/logo.png` to `<note dir>/_attachments/<note
  stem>.png`.

### Step 5 — rename-follow on resolved directories

`crates/basalt-napi/src/commands/notes/rename_attachments.rs`:

- Replace the gate at L36-39 (`organization != "by_note"`) with
  `let settings = AttachmentSettings::from_map(settings);`. `renameAttachmentsWithNote`
  stays the on/off switch.
- Replace `vault.asset_index.all()` + filter (L52-66) with a read-locked pass over
  `vault.asset_index.iter()` that, **per asset**, resolves the old and new target dir
  (the same `resolve` call, `NamingContext` with `note_path = old note path` /
  `new note path`, `original_name = asset.file_name`, `extension = asset ext`,
  `md5 = asset.content_hash`, `attachment_folder = settings.folder`,
  `now = Local::now()`), keeps the asset only when `embeds_by` contains the old note
  path **and** its parent equals the old dir **and** the new dir differs, and collects
  `(AssetInfo, new_dir)`. Drop the read lock before any filesystem call.
- Move files outside the lock (`create_dir_all`, `register_self_writes`, `fs::rename`,
  keeping the file name), then take `vault.write()` **once** to `remove` + `upsert`
  each moved asset; collect `(old, new)` pairs and call
  `rewrite_moved_asset_embeds` unchanged.
- On a failed rename, `rollback_self_write` and continue (today's behaviour).
- `rename_tests.rs` stays green through the legacy mapping; no new test required beyond
  the existing `_attachments/b/logo.png` → `_attachments/renamedB/logo.png` case, which
  now exercises the resolver.

### Step 6 — one-time import of the Obsidian plugin's config

New file `crates/basalt-napi/src/commands/assets/obsidian_import.rs`; add
`pub(crate) mod obsidian_import;` in `commands/assets/mod.rs`.

```rust
pub(crate) fn import_attachment_management(state: &AppState, vault_root: &Path, app: &host::AppHandle);
pub(crate) fn translate(raw: &serde_json::Value) -> Option<Vec<(String, serde_json::Value)>>;
```

- `import_attachment_management` reads
  `<vault_root>/.obsidian/plugins/attachment-management/data.json`. Missing file,
  unreadable file or `translate` returning `None` → return silently. Any other read
  error → `eprintln!("[attachments] import skipped: {err}")`.
- Skip when the current settings map already contains `attachmentPathTemplate` **or**
  `attachmentNameTemplate` (native settings win).
- Merge `translate`'s pairs into `state.config.write().settings`, clone the config,
  drop the lock, then `crate::config::save_config(app, &clone)` — the same shape as
  `commands/settings.rs:8-19`.
- `translate` mapping, from the plugin's own types
  (`src/settings/settings.ts`, `AttachmentManagementPluginSettings` /
  `AttachmentPathSettings`):
  - `attachPath.attachmentPath` (string) → `attachmentPathTemplate`, prefixed by
    `attachPath.saveAttE`: `"obsFolder"` → `"${attachmentfolder}/"`;
    `"inFolderBelow"` → `format!("{}/", attachPath.attachmentRoot)` (only when the root
    is non-empty); `"nextToNote"` → `"${notepath}/"`.
  - `attachPath.attachFormat` → `attachmentNameTemplate`.
  - `dateFormat` → `attachmentDateFormat`.
  - `overridePath` (object) → `attachmentOverrides`. Each entry carries its own
    `saveAttE`/`attachmentRoot`, so apply the **same** prefix rule per entry (an entry
    without `saveAttE` inherits the global prefix), and translate that entry's
    `attachmentPath`/`attachFormat`/`dateFormat`; normalise keys.
  - `excludedPaths` (split on `;`, trimmed, empties dropped) ∪ `excludePathsArray` →
    `attachmentExcludePaths`.
  - `autoRenameAttachment` → `renameAttachmentsWithNote` (bool).
  - `excludeExtensionPattern`: import into `attachmentExcludeExtensions` only when the
    string, after stripping one leading `^`, one trailing `$`, and one surrounding
    `(…)` pair, matches `^[A-Za-z0-9]+(\|[A-Za-z0-9]+)*$`; split the result on `|`.
    Otherwise skip it and `eprintln!("[attachments] excludeExtensionPattern not imported: {pattern}")`.
  - Ignore `originalNameStorage`, `excludeSubpaths`, `disableNotification` (no native
    counterpart; documented in step 3 tables).
- Call site: `crates/basalt-napi/src/commands/boot/set_vault.rs` immediately after
  `*state.session.write() = Some(new_session.clone());` (L114), so both the warm
  (`L157`) and cold (`L224`) `settings` clones returned in `BootResult` carry the
  imported values.
- Tests: `translate` with the plugin's documented defaults
  (`{"attachPath":{"attachmentRoot":"","saveAttE":"obsFolder","attachmentPath":"${notepath}/${notename}","attachFormat":"IMG-${date}","type":"GLOBAL"},"dateFormat":"YYYYMMDDHHmmssSSS","autoRenameAttachment":true,"excludedPaths":"","excludePathsArray":[],"excludeSubpaths":false,"originalNameStorage":[],"overridePath":{},"disableNotification":false}`
  → path `${attachmentfolder}/${notepath}/${notename}`, name `IMG-${date}`, date
  format `YYYYMMDDHHmmssSSS`, `renameAttachmentsWithNote = true`; a second case with
  `saveAttE: "inFolderBelow"`, `attachmentRoot: "media"`, one `overridePath` entry and
  `excludedPaths: "tmp/; archive"`; a third case where `raw` is `{"attachPath": {}}` →
  `None`.

### Step 7 — settings surface

- `apps/desktop/src/renderer/features/settings/lib/settings-data.ts` DEFAULTS: the attachment block
  starts at L44 (`attachmentOrganization`, now behind `fileAssociations` at L41); add
  `attachmentPathTemplate: "" as string`, `attachmentNameTemplate: "" as string`,
  `attachmentDateFormat: "YYYYMMDD" as string`,
  `attachmentOverrides: {} as Record<string, { pathTemplate?: string; nameTemplate?: string; dateFormat?: string }>`,
  `attachmentExcludePaths: [] as string[]`,
  `attachmentExcludeExtensions: [] as string[]` directly after `attachmentNaming` (L55).
- `apps/desktop/src/renderer/features/settings/lib/specs/filesLinks.ts` after the
  `attachmentOrganization` row (L47-63): three `type: "text"` rows —
  `attachmentPathTemplate` ("Attachment path template", placeholder
  `${attachmentfolder}/${notename}`), `attachmentNameTemplate` ("Attachment name
  template", placeholder `${notename}-${date}`), `attachmentDateFormat` ("Attachment
  date format", placeholder `YYYYMMDD`). Each description lists the tokens from step 2.
  Amend the `attachmentFolder` and `attachmentOrganization` descriptions with "ignored
  while a path template is set".
- No IPC or call-site changes: both commands keep their host signatures; the frontend
  reads the imported values from `BootResult.settings` as today.

## Critical files & anchors

- `crates/basalt-vault/src/asset_index/mod.rs` — struct L31-40, `Deserialize` L37-54,
  `rebuild_indices` L83, `upsert` L112, `remove` L173; add the hash bucket here only.
  Its sibling `file_type.rs` gains `FileType::dir_name` and `infer_file_type_by_ext`
  (step 2) so the class list stays in one place.
- `crates/basalt-napi/src/commands/assets/save/pipeline.rs` — `attachment_policy`
  L31-53 and both `match` blocks are the code being replaced; `save_attachment_impl`
  L58 is the single seam every paste path crosses.
- `crates/basalt-napi/src/commands/assets/reorganize.rs` — the duplicated rule set
  (L48-155) that must be deleted, not kept in parallel.
- `crates/basalt-napi/src/commands/notes/rename_attachments.rs` — L36-39 gate and
  L52-66 asset scan; the lock-across-rename structure is what step 5 changes.
- `crates/basalt-napi/src/commands/boot/set_vault.rs` — L114 is the only place where
  a vault becomes current, so the import runs there.

## Verification

Every step compiles and the existing suite passes before the next begins.

1. `cd /home/pranav/Projects/Basalt && cargo test -p basalt-vault asset_index` — unit
   tests from step 1 (hash lookup, round-trip).
2. `cd /home/pranav/Projects/Basalt && cargo test -p basalt-napi naming` and
   `cargo test -p basalt-napi policy` — template/date/precedence tests from steps 2-3.
3. `cd /home/pranav/Projects/Basalt && cargo test -p basalt-napi save`
   — the rewritten `save/mod.rs` tests still assert `_attachments/pic.png`,
   `_attachments/report/scan.pdf`, `notes/report.png`, `projects/_attachments/report.png`,
   `_attachments/cover.png`, `photo.png` for the legacy settings, plus the new
   folder-scoped dedup case: same bytes into `a.md` and `b.md` with `by_note` produce
   two files.
4. `cd /home/pranav/Projects/Basalt && cargo test -p basalt-napi reorganize`
   and `cargo test -p basalt-napi rename` — including the new template-based reorganize test
   and the existing `rename` test that asserts `_attachments/b/logo.png` →
   `_attachments/renamedB/logo.png` and the embed rewrite.
5. `cd /home/pranav/Projects/Basalt && bun run lint:rust` (clippy `-D warnings` + whole
   workspace tests), `bun run lint`, and `bun run test` (the frontend suite includes the
   view-registry and entry-routing tests added by `da856395`, plus any settings-spec
   assertions my new rows touch).
6. Dedup cost: add `[[bench]] name = "asset_lookup" harness = false` to
   `crates/basalt-vault/Cargo.toml` and `crates/basalt-vault/benches/asset_lookup.rs`
   building 25 000 `AssetInfo` entries with distinct 8-hex hashes, then in the same
   bench measure (a) `find_by_hash_in_dir` and (b) an inline linear scan over
   `idx.iter()` for the same hash. Run
   `cd crates/basalt-vault && cargo bench --bench asset_lookup -- --quick` and record
   both medians in the commit message: (a) must land under 1 µs, (b) is the baseline
   the paste path used to pay.
7. End-to-end (manual, real app): `cd /home/pranav/Projects/Basalt && bun run dev`,
   open a vault, Settings → Files & links, set path template
   `${attachmentfolder}/${notename}` and name template `${notename}-${date:YYYYMMDD}`.
   In `projects/report.md` paste an image → asset at
   `_attachments/report/report-<today>.png` and the editor shows
   `![[_attachments/report/report-<today>.png]]`. Paste the same image again → one
   file, same embed. Paste it in `other.md` → `_attachments/other/other-<today>.png`.
   Clear both templates and set organization `by_note` → the next paste lands at
   `_attachments/<note stem>/pasted-image.png`. Then click the saved PNG in the file
   explorer → it opens in the asset leaf (image viewer), and Assets view → row → Open
   routes through the shell's `onOpen` — both prove the new entry layer still classifies
   files this pipeline writes.
8. Import end-to-end: with templates cleared, place the plugin-default `data.json` (see
   step 6 test payload) at `.obsidian/plugins/attachment-management/data.json`, restart
   the app, reopen the vault → Settings show path
   `${attachmentfolder}/${notepath}/${notename}`, name `IMG-${date}`, date
   `YYYYMMDDHHmmssSSS`; paste in `Folder/note.md` → `_attachments/Folder/note/IMG-<timestamp>.png`.
   Reopen the vault again → values unchanged (import is idempotent because native keys
   now exist).
9. Reorganize idempotence: Assets view → Reorganize with the template from step 7 →
   report `files_moved > 0` once, then Reorganize again → `files_moved = 0`.

## Assumptions & contingencies

- **Dedup is scoped to the resolved folder**, so the same screenshot pasted into two
  notes produces one file per note. If vault-wide dedup is wanted instead, pass `""` as
  the `dir` argument to `find_by_hash_in_dir` in step 3 (one line).
- **Policy stays global** (the existing `config.json` settings map), not per-vault;
  importing `.obsidian` therefore writes the policy of whichever vault is opened first,
  and a second vault with a different plugin config will not overwrite it (native keys
  already exist). If per-vault policy is later required, feed `AttachmentSettings::from_map`
  from a per-vault store — call sites do not change.
- **`${originalname}` is the name delivered with the save request**, not the
  first-seen name; the plugin's md5-keyed `originalNameStorage` is not imported. If
  that history is required, import it into an `attachmentOriginalNames` map keyed by
  md5 and resolve `${originalname}` through it in `NamingContext`.
- **chrono availability**: `crates/basalt-napi/Cargo.toml:57` has `chrono = "0.4"`
  with default features, so `Local::now()` is available in the command layer. If a
  test needs a fixed clock, pass `now` explicitly (all resolver functions already take
  it as a parameter). If `Local` resolution panics in a headless CI container, fall
  back to `chrono::Local::now()` inside the command and a fixed `NaiveDateTime` in
  tests — never introduce a second formatter.
- **Two classifiers, on purpose**: Rust `FileType` (`asset_index/file_type.rs`) decides
  placement (`by_type`, `${filetype}`) and index metadata; TypeScript
  `MEDIA_EXTENSION_GROUPS` (`packages/ui/src/lib/media.ts`) decides which assets the
  in-app viewer claims. They overlap but are not the same question (`pdf` is a
  `Document` in Rust and deliberately excluded from the asset leaf). If a single shared
  table is wanted later, ship `FileType::as_str()` over IPC and derive the TS list from
  it — do not hand-maintain two identical lists in this change.
- **Cache compatibility**: adding `hash_lookup` changes the serialized `AssetIndex`
  shape, but the custom `Deserialize` reads only `assets` and rebuilds, so old cache
  files keep decoding. If a redb cache built by this version is read by an older build
  and fails to decode, the existing cache-recovery path in `core/cache.rs` handles it
  by rebuilding from the vault walk; do not add a migration.
