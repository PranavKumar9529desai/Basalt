---
title: "Compatibility and limits"
description: "Supported formats, import behavior, platform packaging and the known limits of this pre-1.0 Basalt build."
section: start-here
archetype: guide
order: 5
group: "Start Here"
---
Basalt is pre-1.0 and actively developed. The latest published release is
v0.12.0; `main` may be ahead of it. This page lists what ships today and what is
explicitly not claimed. Basalt is an independent project and is not affiliated
with, endorsed by, or a clone of Obsidian.

## Platforms and distribution

- Basalt is a **desktop app** for Linux, macOS and Windows. There are no mobile
  apps, hosted sync service, account system or real-time collaboration.
- Prebuilt release assets come from the repository's release workflow:
  Linux x86_64 AppImage, macOS arm64 DMG and Windows x86_64 NSIS installer.
  CI artifacts are unsigned and macOS notarization is skipped; expect OS
  security prompts.
- The one local source install path (`bun run install:local`) installs the
  Linux unpacked tree under `~/.local`. See [Install Basalt](/docs/start-here/install).
- Vaults are plain local folders. Per-vault state lives in
  `.basalt/workspace.redb` and hotkey overrides in `.basalt/hotkeys.json`;
  disposable metadata/search caches live in the app cache directory.

## Formats and interop

### Reads and writes

- Markdown notes, `[[wikilinks]]`, `[[note|aliases]]`, embeds, `#tags` and YAML
  frontmatter.
- JSON Canvas `.canvas` files (JSON Canvas 1.0, bidirectional with Obsidian
  Canvas; unknown node types round-trip verbatim).
- Obsidian Kanban `.kanban.md` boards with the frontmatter marker
  `kanban-plugin: board`, `list` or `table`.
- Excalidraw `.excalidraw` and `.excalidraw.md` drawings.
- Dataview-syntax `dataview` / `dql` code fences (`TABLE`, `LIST`, `TASK`) and
  interactive `tasks` fences.
- `.base` files opened as native Bases leaves (Table, Cards, List and Kanban
  views, filters, formulas, summaries, grouping, inline property editing and
  CSV export).

### Not supported or not claimed

- **Arbitrary Obsidian community plugins do not run.** There is no full
  compatibility with every Obsidian plugin or theme, and Obsidian's plugin API
  is not available. Basalt's plugin host is a separate sandboxed
  `wasm32-wasip2` / WIT component system with capability declarations, lazy
  `wasmtime` guests, per-store memory limits, sandboxed iframe UI for plugin
  leaves and discovery only under `<vault>/.basalt/plugins/<id>/`. Version and
  capability mismatches fail closed. The plugin ecosystem is smaller today;
  example guests live under `apps/plugins/examples/`.
- **Obsidian themes are not drop-in.** Basalt uses its own theme system. CSS
  snippets under `.basalt/snippets/` or `.obsidian/snippets/` are discovered
  read-only and can be enabled from Settings, with enablement stored in
  `WorkspaceDb`.
- **Templater's arbitrary JavaScript templating does not run.** Native
  templates cover `{{title}}`, `{{date}}`, `{{date:format}}`, `{{time}}`,
  template folders and daily/periodic-note templates only.
- **Dataview's plugin JavaScript does not run.** Basalt's native Rust DQL
  engine handles `dataview`/`dql` fences and supports frontmatter plus inline
  `key:: value` fields, including task-line inline fields, as queryable and
  editable properties (see [Properties](/docs/guides/properties) and
  [DQL overview](/docs/guides/dql/overview)). It is not full Dataview parity:
  DataviewJS and arbitrary Dataview plugin APIs are not supported.
- **Inline code fences tagged `base` are not supported.** Create or open a
  `.base` file; it mounts as a Bases leaf.
- **Bases is not at full Obsidian Bases 1.15 parity.** The repository's
  planning/audit document
  [`docs/research/obsidian-bases-parity-plan.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/research/obsidian-bases-parity-plan.md)
  records audited partial and missing behavior; its scope excludes map view,
  third-party `registerBasesView` view-type APIs, Publish rendering and
  mobile-shell parity. Treat the guide and audit as current limits, not a
  parity guarantee.
- **Obsidian import is deliberately bounded.** `.obsidian` is never modified.
  Settings import reads only a known set of files (each capped at 1 MiB),
  fills only settings not already configured in Basalt, keeps conflicts, skips
  unsupported or malformed values, and skips `community-plugins.json`,
  `hotkeys.json` and `graph.json` (no Basalt equivalent). In particular,
  `.obsidian/hotkeys.json` is not imported; Basalt hotkeys live in
  `.basalt/hotkeys.json`. Revert only removes imported values that are still
  unchanged. `.obsidian/bookmarks.json` is imported once when the Basalt
  bookmark store is empty (read-only, never written back); invalid entries are
  reported as warnings. Obsidian workspace layout files are not imported.
  Details: [Coming from Obsidian](/docs/start-here/coming-from-obsidian).
- **No full editor parity is claimed.** The repository's research notes under
  `docs/research/` record dated comparisons and open gaps versus Obsidian
  (for example
  [`obsidian-editor-vs-basalt-2026-10.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/research/obsidian-editor-vs-basalt-2026-10.md)
  and
  [`obsidian-live-preview-vs-basalt.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/research/obsidian-live-preview-vs-basalt.md)).
  They are research snapshots, not feature promises or current guarantees.

## Performance and evidence

The stated bar is sub-16 ms typing, under 800 ms TTI and under 150 ms search on
25,000-note vaults. Performance claims are evaluated at 25k notes or more;
small-vault numbers are not evidence. Dated packaged-benchmark snapshots and
their trade-offs live in
[`docs/benchmarks/`](https://github.com/PranavKumar9529desai/Basalt/tree/main/docs/benchmarks)
(see its README for the archive table).

- Archived results include **trade-offs, not only wins**. For example, the
  latest archived post-remediation run recorded TTI webview mixed
  `680.4–1020.8 ms` (one off-workspace vsync wait) versus the earlier Stage 4
  final run at `602.8–688.9 ms` inside the `<800 ms` target; `editor-typing`
  dispatch p95 improved on 7/9 rows while structural-cost cells worsened on
  8/45. Some gates remain open.
- Graph is designed for 25,000-node vaults with a native Rust layout and
  WebGL2 renderer; the Phase 1 release bench recorded `13.57–13.95 ms/step` at
  25k nodes (~180k edges), and the ADR-0148 final verification archive is still
  pending.
- DQL guide numbers at 25k (`≤5 ms` scan/filter, `≤4 ms` sort+limit, `≤15 ms`
  flatten/group) are targets, not a blanket guarantee for every query or vault.
- **There is no committed measured Obsidian head-to-head benchmark**, so no
  "N× faster than Obsidian" claim is made.

The [performance architecture page](/docs/architecture/performance) lists the
standing design constraints; `docs/conventions/performance-work.md` in the
repository is the methodology.

## Other limits

- Obsidian community plugin count and ecosystem are not matched; Basalt's
  plugin catalogue/examples are small today.
- Real-time collaboration, hosted sync and mobile apps are out of scope.
- Pre-1.0 status means formats, UI flows and settings may still change; check
  the published release version and the repository's ADRs for rationale and
  dated decisions.

