# ADR-083: Obsidian Configuration Import — Background Onboarding from `.obsidian`

**Decision (TL;DR):** A new `onboarding` feature owns a one-way, read-only import of an existing vault's `.obsidian/` configuration into Basalt's own settings. Detection and translation run **in the background after the first index settles**, costing nothing on the boot path. The result surfaces as a single actionable toast — **Apply** / **Not now** — with a per-vault *"Don't ask again"* checkbox. There is **no** pre-apply wizard, no preview modal, and no blocking step. `.obsidian` is never written; notes are never moved or renamed; importing configuration is not importing a workspace.

**Status:** Accepted (2026-10-21).
**Date:** 2026-10-21
**Extends:** ADR-029 (core plugins), ADR-030 (settings registry), ADR-038 (two-tier boot), ADR-042 (kanban), ADR-051 (calendar), ADR-054 (boot-stage readiness), ADR-056 (WorkspaceDb), ADR-057 (vault-relative identity), ADR-082 (path/OS seams)
**Sources:** Obsidian (`.obsidian/` config layout, `attachmentFolderPath` conventions, moment-style date formats), VS Code (one-time import prompt that never blocks startup), Obsidian's own "vault is a folder" model (config travels with the vault)

---

## 1. Context

Basalt natively implements most of what an Obsidian user's configuration describes: attachments and link formatting, editor behavior, daily/periodic notes, templates, calendar, kanban, canvas, drawing, graph, bookmarks, tasks, and themes (including bundled `obsidian-*` theme ports). A user arriving with an existing vault therefore starts from Basalt defaults that contradict settings they made years ago — wrong attachment folder, wrong daily-note format, wrong link style, wrong accent color.

Two constraints shape the design:

1. **Boot is sacred.** AGENTS.md targets <800 ms TTI and <150 ms search. An import that runs on the boot path, or a first-run modal that gates rendering, trades the product's core promise for a convenience feature.
2. **Configuration is *not* the vault.** Obsidian's `.obsidian/` is untrusted input in the general case: vaults are synced, shared, cloned from Git, and occasionally hand-edited. Whatever reads it must never write it, never follow a path out of the vault, and never execute anything it finds.

The naive design — a first-run wizard that previews every mapped key and waits for approval — was rejected: it stalls the first seconds of the app precisely when the user is judging speed, and it demands decisions on ~60 settings of which maybe eight matter.

## 2. Decision

### 2.1 One module: `onboarding`

All import concerns live in a single feature module, `apps/tauri/src/features/onboarding/`:

- **detection** — does this vault have `.obsidian/`, and does it contain anything importable?
- **translation** — pure functions from Obsidian's JSON shapes to Basalt setting keys/values;
- **decisions** — what was applied, skipped, lost, or refused, as data;
- **surfacing** — the toast, the persisted per-vault dismissal, and a read-only summary.

Applying settings is orchestration and therefore belongs to the `shared/` layer (features never import features). The onboarding feature returns a **plan**; the shared layer writes it. The plan is data, so it is testable without a vault, a store, or a webview.

The module is split by responsibility, one job per file. Importers never touch the filesystem, and the applier is the only writer — so "what did we read" and "what did we change" are never the same code path.

```
apps/tauri/src/features/onboarding/
├── components/
│   └── ObsidianImportToast.tsx   # the only UI: Apply / Not now / don't ask again
├── hooks/
│   └── useObsidianImport.ts      # lifecycle only: index-ready → build plan → toast → apply
├── lib/
│   ├── plan.ts                   # Plan / PlanEntry / Decision types + builder (no I/O)
│   ├── apply.ts                  # apply(plan) and revert(); the ONLY writer
│   ├── dismissal.ts              # per-vault "don't ask again" record (WorkspaceDb, ADR-056)
│   ├── summary.ts                # read-only report rows for the palette view
│   ├── commands.ts               # palette commands (import / summary / revert)
│   └── sources/
│       ├── index.ts              # source registry: read order + v1 enablement
│       ├── app.ts                # app.json → links, new-file location, editor flags, attachments
│       ├── appearance.ts         # appearance.json → accent, fonts, size, light/dark
│       ├── dailyNotes.ts         # daily-notes.json → folder, format, template
│       ├── templates.ts          # templates.json → templateFolder (folder only)
│       ├── graph.ts              # graph.json → filters + color groups
│       ├── bookmarks.ts          # bookmarks.json → bookmark items
│       ├── hotkeys.ts            # hotkeys.json → binding overrides behind a command-id allowlist
│       └── corePlugins.ts        # core-plugins.json → visibility of natively implemented leaves
├── types.ts                      # source-agnostic plan/result types
└── index.ts                      # the only legal import surface
```

Rust owns the single read seam: `apps/tauri/src-tauri/src/commands/onboarding.rs` exposes one command that returns a **size-capped, traversal-checked** map of the handful of config files listed in §2.4. Translation stays in TS because the mapping is UI-shaped (setting keys and option vocabularies), not compute. No feature store is added: settings remain in the settings store and the dismissal flag lives in `WorkspaceDb`. One hook, zero stores, `.obsidian/` read exactly once per vault.

Adding a source means adding one file under `sources/` plus one registry line — never growing `plan.ts`, `apply.ts`, or the toast.

### 2.2 Timing: after the first index settles — never on the boot path

The trigger is the existing index-ready transition (ADR-038/054), not first paint, not app mount:

- Before TTI: one directory existence probe. If `.obsidian/` is absent, nothing else happens, ever.
- After indexing reaches ready: schedule via idle callback. Translation is a handful of small JSON reads — microseconds — not a reason to touch the boot pipeline.
- The import never starts a second indexing pass, never touches the watcher, and never blocks first input.

If a vault is switched mid-import (ADR-064), the plan is discarded with the session; a plan is only valid for the vault root it was computed from.

### 2.3 Interaction: one toast, no wizard

After a plan is computed, and only if it is non-empty:

- **Apply** — writes the plan (single batched settings write), then toast confirms with counts: applied / skipped / not portable.
- **Not now** — nothing is written. The offer remains reachable from the palette (`onboarding:import-obsidian`); no re-prompt in the same session.
- **Don't ask for this vault again** (checkbox on the toast) — persisted per vault, and remembered regardless of whether Apply or Not now was chosen. A dismissed vault is never prompted again; the palette command still works.

Dismissal is per vault because the decision is per vault: a user with two vaults may want Obsidian's setting in one and Basalt's defaults in the other. Remote/virtual changes to `.obsidian` do not re-prompt — the import is one-shot, not a sync.

### 2.4 Import scope

Importable, in order of fidelity. Anything not listed is out of scope by omission, not by accident.

**Tier 1 — direct copy (Obsidian `app.json` / `appearance.json` / feature files → Basalt key):**

| Obsidian source | Basalt key | Notes |
|---|---|---|
| `newLinkFormat` | `newLinkFormat` | `shortest`/`absolute`-style values do not exist in Basalt; collapse to `wikilink`/`markdown` |
| `alwaysUpdateLinks` | `autoUpdateLinks` | rename → update is the same behavior |
| `newFileLocation` | `defaultNoteLocation` | `root`/`current`/`folder` → `vault-root`/`same-folder`/`specified-folder` |
| `attachmentFolderPath` | `attachmentFolder` + `attachmentOrganization` | **decode, do not copy** — see §2.5 |
| `defaultViewMode` | `defaultViewMode` | |
| `readableLineLength`, `strictLineBreaks`, `showLineNumber` | `readableLineLength`, `strictLineBreaks`, `showLineNumbers` | `showLineNumber` → `showLineNumbers` |
| `foldHeading`, `autoPairBrackets`, `tabSize`, `vimMode` | same-named keys | |
| `accentColor` | `accentColor` | hex string passes through |
| `baseFontSize` | `fontSize` | |
| `interfaceFontFamily`, `textFontFamily`, `monospaceFontFamily` | `fontFamily`, `textFontFamily`, `monospaceFontFamily` | |
| `theme` | `theme` | light/dark only; system-follow is Basalt's own choice, not imported |
| `daily-notes.json` → `folder`, `format`, `template` | `dailyNotesFolder`, `dailyNoteDateFormat`, `dailyNoteTemplate` | moment tokens are identical in both products |
| `templates.json` → `folder` | `templateFolder` | **folder only** — Basalt has no template-date-format setting to receive `dateFormat` |
| `graph.json` → `colorGroups`, `showTags`, `showAttachments`, `hideUnresolved`, `showOrphans`, node/link sizing | graph filter + color-group state | the only non-settings target in Tier 1 |
| `bookmarks.json` items | bookmarks feature | file/folder/search/heading kinds only |
| `core-plugins.json` | native leaf/plugin visibility | only ids Basalt implements; unknown ids ignored |
| `hotkeys.json` | keybindings overrides | only through a declared command-id map; unmapped bindings are skipped and counted |

**Tier 2 — reserved, NOT in v1 scope.** These are documented here so a user request has a decided shape, not so they can be half-built. Nothing below ships in v1: no `sources/` file, no toast row, no summary entry. Each is a small additive importer when requested — never a rewrite of the plan/apply path.

| Feature | Source | What it would map | Why reserved |
|---|---|---|---|
| Bundled Obsidian theme mapping | `appearance.json` → `cssTheme` | exact-name match to a bundled `obsidian-*` port (Minimal, AnuPpuccin, Border, Things, Catppuccin, Primary, Composer…) | name↔port matching is fuzzy by nature; a wrong guess re-skins the whole app. Never fall back to a "closest" theme — only an exact normalized match, else skip and report |
| Periodic notes (weekly/monthly/quarterly/yearly) | `daily-notes.json`, or Periodic Notes plugin `data.json` | folder, format, template for each period | Basalt's periodic keys and moment tokens line up 1:1, but enabling periods changes which notes get created — deferred until the daily path is proven |
| Kanban board defaults | kanban plugin `data.json` | lane width, date format, new-card placement | board files carry their own settings; global defaults barely matter until boards exist |
| Dataview defaults | dataview `data.json` | only the settings Basalt's native queries honor | no pseudo-DQL porting; key-by-key review required |
| Excalidraw defaults | excalidraw `data.json` | font, stroke, grid, export options | most of the plugin's data is per-drawing, not global |
| Calendar settings | calendar plugin `data.json` | `calendarWeekStart`, `calendarShowWeekNumbers` | small, but Basalt's calendar already defaults sanely |
| Property types | `types.json` | property → type for note-properties inference | property vocabularies diverge; needs its own conflict policy |
| CSS snippets | `snippets/*.css` | inventory + "N snippets not portable" in the summary | there is no CSS injection surface; importing the files would be a claim we cannot honor |

**Never imported** (§3 has the reasoning):

- `workspace.json`, `workspace-mobile.json` — layouts, pane sizes, scroll positions, open-tab sets.
- `plugins/*/main.js`, `styles.css`, `manifest.json`; `community-plugins.json` enable-state.
- `themes/*/theme.css`, `snippets/*.css` — no CSS injection surface exists, and none will be added for this. Snippet **inventory** (counting, not applying) is Tier 2.
- `.trash/`, caches, `sync.json`, `publish.json`, `app.json` internals tied to Obsidian's runtime (`legacyEditor`, `livePreview` toggles for a different renderer).
- Any `data.json` of a plugin Basalt does not implement.

### 2.5 Attachments are a decode, not a copy

Obsidian stores both the folder and the organization scheme in one string, `attachmentFolderPath`:

| Obsidian value | `attachmentFolder` | `attachmentOrganization` |
|---|---|---|
| `""` (Vault root) | `""` | `vault_root` |
| `"./"` (same folder as note) | `""` | `same_folder` |
| `"./assets"` (subfolder under note's folder) | `assets` | `subfolder` |
| `"assets"` (specified folder) | `assets` | `flat` |

A literal copy would put the string `"./assets"` into a folder field and silently lose the organization semantic. Cases with Obsidian-only tokens (`$currentFolder` combined with a named subfolder that Basalt cannot express) apply the folder and fall back to `flat`, and are reported as lossy.

### 2.6 Applying is non-destructive

- A key is written **only if its current Basalt value equals the Basalt default**. A value the user (or a prior import) already changed is never overwritten; it is counted as a conflict in the summary.
- The whole plan is one batched write, so a partial apply is not a reachable state.
- Before writing, the previous values of touched keys are captured. A "Revert Obsidian import" action restores them; after that the import is considered un-applied.
- Applied values are recorded as a plan result with provenance (`imported` vs `default`), so later debugging ("why is my attachment folder `assets`?") has an answer without asking the user.

### 2.7 `.obsidian/` is untrusted input

- Read-only. No file under `.obsidian/` is ever created, modified, or deleted by the importer.
- Paths resolved through the existing vault path seam (ADR-057/082) — a configured folder that escapes the vault root, or a symlinked `.obsidian/`, is refused, not followed.
- JSON is parsed defensively: size cap per file, unknown keys ignored, wrong types treated as absent. A malformed file degrades that one group; it does not fail the import and does not surface a modal error.
- Nothing read from `.obsidian/` is executed, injected as CSS, or echoed as HTML.

### 2.8 Reporting

The toast carries counts and nothing else. The full report — per-key applied / skipped (reason) / conflict / lossy — is a read-only palette view (`onboarding:obsidian-import-summary`). No settings screen is added for this feature; it produces no state of its own beyond the per-vault dismissal record.

## 3. What does NOT change

- **Boot path.** No new stage, no eager JSON parsing, no waiting on the import for first paint or index readiness.
- **The vault.** No note is created, moved, renamed, or rewritten. Changing `attachmentFolder` affects future attachments only; existing attachments stay where they are.
- **`.obsidian/`.** Byte-identical before and after.
- **Obsidian parity claims.** Imported values are Basalt settings. Where Basalt has no equivalent, the value is dropped and reported — never emulated with a shim.
- **Settings registry.** No new section, no new keys added solely to host an import. Import targets existing keys.

## 4. Consequences and risks

- **Silent-ish by design.** Because nothing is previewed, a wrong translation is felt later, not before apply. Mitigations: only-defaults are written, everything is revertable in one action, and the summary attributes every value.
- **Mapping drift.** Obsidian's config is versionless in practice. Translation must be total: unknown fields ignored, missing fields absent, no `unwrap` on a key that "should" exist.
- **Theme name matching is best-effort.** A theme Basalt does not ship stays unapplied; the import must say so rather than approximate with the visually nearest theme.
- **Hotkeys are the lossiest group.** Command ids differ; the allowlist will be short. That is acceptable — silently porting a conflicting binding is worse than not porting it.
- **One-shot, not sync.** Users who change Obsidian settings later must re-run the palette command. Accepted: a watcher on `.obsidian/` would reintroduce exactly the coupling this ADR avoids.
- **The Tier 2 table is a decision ledger, not a backlog.** Unbuilt rows must never leak into v1 behaviour: no speculative `sources/` file, no placeholder toast row, no "coming soon" summary entry. A reserved feature appears only when its own translation and tests exist.
- **New per-vault state.** The dismissal flag persists in `WorkspaceDb` (ADR-056) and is covered by the existing workspace teardown on root switch (ADR-064).

## 5. Alternatives considered

| Alternative | Why rejected |
|---|---|
| First-run wizard with per-group preview and confirm | Stalls the moment the user is measuring speed; demands ~60 decisions to affect ~8 things. Kept only as an opt-in palette command. |
| Apply automatically, no prompt | Config is user intent, not app metadata. Overwriting without a decision is worse than Basalt defaults, especially for attachment/link behavior that changes future file layout. |
| Reuse Obsidian's `.obsidian/` live (read settings at runtime) | Couples the app to a schema it does not own and makes every read a fallback chain. Imports must be one-way copies. |
| Generic `plugins/*/data.json` mapping | Unbounded, unversioned, per-plugin semantics. Only natively implemented plugins get adapters. |
| Modal error on malformed config | A partially corrupted shared vault should not greet the user with a dialog. Degrade, report, move on. |
