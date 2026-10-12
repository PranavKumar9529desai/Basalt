# Wayfinder Map: Native Editor Ergonomics ("The Missing 6")

> Canonical planning artifact. Tickets live in `tickets/`.
> Frontier query: open tickets (`status: open`) with no unresolved `Blocked by` entries, in ticket order.
> Resolving: write the answer into the ticket's **Resolution** section, flip `status: closed`, append a gist line to **Decisions so far** below.

## Destination

Deliver the top 6 high-demand Obsidian editor and workflow capabilities natively in Basalt with zero third-party plugin security risk, sub-16ms typing latency preservation, and zero runtime dependencies:

1. **Selection Word & Character Count** (`better-word-count`, 620K downloads): live status-bar counter displaying selected vs. document word/char counts.
2. **Outliner Keymap & Tree Ops** (`obsidian-outliner`, 1.45M downloads): Tab/Shift-Tab subtree indent/dedent, Alt-Arrow list item movement, task checkbox toggle.
3. **Floating Editing Toolbar** (`editing-toolbar`, 2.02M downloads): selection-anchored popover for quick Markdown formatting.
4. **Recent Files Dock & Switcher** (`recent-files-obsidian`, 1.21M downloads): LRU history tracking, dock view panel, and fast switcher command.
5. **Vault Note Linter** (`obsidian-linter`, 1.19M downloads): sub-millisecond Rust format pass on save (frontmatter formatting, heading spacing, trailing whitespace).
6. **Tag Wrangler** (`tag-wrangler`, 1.12M downloads): vault-wide tag rename and merge via Tantivy index with hierarchical tag support.

## Context & Invariants

- **Single Contributor Constraint**: Boring, minimal code over abstractions. No external libraries where CM6 or standard DOM already solves it.
- **Performance Invariant**: Sub-16ms typing latency (ADR-033). All CM6 extensions must run inside frame budget; heavy IO (linting, tag rename) runs in Rust backend (`crates/basalt-vault`).
- **Styling**: Strict `--sat-*` theme tokens; shadcn/Radix primitives in `packages/ui/`.
- **Registries**: Views route through `viewRegistry` (ADR-011); commands route through `packages/commands/`.

## Tickets

| # | Title | Type | Blocked by | Status |
|---|-------|------|-----------|--------|
| T1 | Selection Word & Character Count in StatusBar | task | — | closed |
| T2 | Outliner Keymaps & List Subtree Operations | task | — | closed |
| T3 | Floating Editing Toolbar on Text Selection | task | T2 | in_progress |
| T4 | Recent Files LRU Dock View & Palette Switcher | task | — | closed |
| T5 | Fast Vault Note Linter on Save | task | — | closed |
| T6 | Tag Wrangler: Vault-wide Tag Rename & Merge | task | — | closed |

## Decisions so far

- (2026-10-12, planning) Reject un-sandboxed Obsidian JS compatibility layer based on empirical download statistics and malware risk.
- (2026-10-12, planning) Implement the 6 high-volume editor utilities natively in Basalt.
- (2026-10-12, T5 closed) Pure Rust linter in `crates/basalt-vault/src/linter.rs` (5 rules) wired into `save_note` write choke point with live CM6 doc mirror-back and editor settings toggles.
- (2026-10-12, T1/T4/T6 closed) Selection-aware StatusBar counts, bounded localStorage LRU dock + palette switcher, and Rust write-choke tag rename/delete IPC with clash-merge UI.
- (2026-10-12, T2 closed) Outliner Tab/Shift-Tab subtree indent/dedent and Mod-Shift-Arrow moves in `packages/editor/src/input/outliner-keymap.ts` with 4-space CommonMark indent unit and tree-guarded markers.
