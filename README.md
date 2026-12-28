<p align="center">
  <img src="assets/branding/basalt-banner.png" alt="Basalt — Obsidian-first, local-first Markdown workspace" width="100%">
</p>

<p align="center">
  <a href="https://github.com/PranavKumar9529desai/Basalt/actions/workflows/ci.yml"><img src="https://github.com/PranavKumar9529desai/Basalt/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/PranavKumar9529desai/Basalt/releases/latest"><img src="https://img.shields.io/github/v/release/PranavKumar9529desai/Basalt" alt="Latest release"></a>
  <a href="https://github.com/PranavKumar9529desai/Basalt/stargazers"><img src="https://img.shields.io/github/stars/PranavKumar9529desai/Basalt" alt="Stars"></a>
  <img src="https://img.shields.io/badge/platforms-Linux%20%7C%20macOS%20%7C%20Windows-informational" alt="Platforms">
  <img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT">
</p>

<p align="center">
  <strong>Your Obsidian vault. Without the plugin stack.</strong><br>
  Obsidian-first, local-first Markdown workspace — powered by a native Rust engine.
</p>

<p align="center">
  <a href="https://basalt-web.pages.dev"><strong>Website</strong></a> ·
  <a href="https://github.com/PranavKumar9529desai/Basalt/releases/latest"><strong>Download latest release</strong></a> ·
  <a href="https://basalt-web.pages.dev/docs/intro"><strong>Read the docs</strong></a> ·
  <a href="#install">Install from source</a>
</p>

Basalt is a desktop knowledge workspace built for Obsidian vaults. Open your folder as-is — plain Markdown, `[[wikilinks]]`, YAML frontmatter, `.canvas`, `.kanban.md`, `.excalidraw.md`, `.base` — and get the workflows people usually assemble from a stack of community plugins: drawing, DQL queries, Bases, Kanban, tasks, calendar, templates, tags, folder browsing, preview search and graph are built in.

**Status:** pre-1.0, actively developed. The latest published release is [v0.11.0](https://github.com/PranavKumar9529desai/Basalt/releases/latest); `main` may be ahead of it.

## Table of contents

- [Obsidian-first](#obsidian-first)
- [What you would otherwise install](#what-you-would-otherwise-install)
- [See it in action](#see-it-in-action)
- [Also built in](#also-built-in)
- [Why it runs fast](#why-it-runs-fast)
- [Plugins without the trust fall](#plugins-without-the-trust-fall)
- [Performance, measured](#performance-measured)
- [Compatibility and honest limits](#compatibility-and-honest-limits)
- [Install](#install)
- [First five minutes](#first-five-minutes)
- [Documentation and contributing](#documentation-and-contributing)
- [Community](#community)
- [Acknowledgements](#acknowledgements)
- [License](#license)

---

## Obsidian-first

**Obsidian-first, not merely Obsidian-compatible.** Basalt is built around your existing Obsidian vault: its folder layout, Markdown files, `[[wikilinks]]`, frontmatter, attachments, `.canvas`, `.kanban.md`, `.excalidraw.md` and `.base` documents are the primary input — not an afterthought or an import step.

No account, no sync service, no cloud, no conversion. Your vault stays a plain folder of files on disk. Basalt is an independent project, not affiliated with or endorsed by Obsidian.

- **Open your vault, keep your files.** Read and write Obsidian's open formats directly; deleting Basalt leaves a normal Markdown folder behind.
- **The plugin stack is native.** The features people install eight or ten community plugins to get are built into the app, not running as extra JavaScript on your hot path.
- **The engine is Rust.** Parsing, indexing, search, queries, task scanning, graph layout and vault state live in 19 Rust crates instead of the renderer's JavaScript thread.
- **The claims are checkable.** Dated 25k-note benchmarks, reproducible screenshots and ADRs live in this repo; where something is a target or still open, it is labelled as such.

---

## What you would otherwise install

Obsidian core already includes Canvas, Bases, Templates, Daily Notes, Bookmarks, Graph and Workspaces. This table compares the **complete workflow people assemble** — core plus the community plugins commonly added for it. Where Obsidian has a core feature, the delta is native Rust integration, format parity and depth, not existence.

| Workflow | Obsidian today | Basalt — built in |
| :--- | :--- | :--- |
| Hand-drawn diagrams | ❌ Install the **Excalidraw** community plugin | ✅ **Drawing** — `.excalidraw` / `.excalidraw.md`, theme-matched canvas, text extracted for search, note transclusion |
| Cross-note queries | ❌ Install **Dataview** for DQL | ✅ **DQL** — `TABLE` / `LIST` / `TASK`, `FROM` / `WHERE` / `FLATTEN` / `GROUP BY` / `SORT`, aggregates; Rust source push-down, projection analysis and top-K heaps |
| Database views | Core **Bases**; extra views and editing usually need plugins | ✅ **Bases** — Table / Cards / List / Kanban views, filters, formulas, summaries, grouping, inline property editing; Rust-owned typed config patches preserve unknown keys and order |
| Kanban boards | ❌ Install the **Kanban** community plugin | ✅ **Kanban** — Obsidian-format `.kanban.md` (`kanban-plugin: board`), drag-and-drop, Markdown toggle, task signifiers |
| Tasks & projects | ❌ Install the **Tasks** community plugin | ✅ **Tasks** — statuses, priorities, due/scheduled/start dates, recurrence, dependencies, interactive task query blocks, board view and task modal |
| Event calendar | ❌ Install the **Calendar** + **Full Calendar** community plugins for a month/week/day event calendar | ✅ **Full Calendar** — Month / Week / Day / Events views, week numbers, drag-and-drop events, done toggle, search, linked notes; ICS-compatible `VEVENT`s stored inside Markdown notes |
| Daily notes & journals | Core **Daily Notes**; ❌ **Calendar** + **Periodic Notes** plugins add the monthly calendar dock and weekly/monthly/quarterly/yearly notes | ✅ **Daily notes + daily calendar dock** — monthly activity/task-marker dock, daily / weekly / monthly / quarterly / yearly notes and templates |
| Templates | Core **Templates**; **Templater** adds scripting | ✅ **Templates** — `{{title}}`, `{{date}}`, `{{date:format}}`, `{{time}}`, template folder, periodic-note templates |
| Formatting on selection | Formatting hotkeys; ❌ **Editing Toolbar** adds a selection popup | ✅ **Floating toolbar** — bold, italic, strikethrough, inline code, colored highlights, link and heading actions (enable in Settings → Editor) |
| Tag management | Core tags; ❌ **Tag Wrangler** adds bulk rename/delete | ✅ **Tags** — canonical tag model, previewed rename/delete with undo, hierarchical tag queries, untagged hygiene |
| Folder browsing | Core **File Explorer** | ✅ **Folder view** — Cards and List layouts, rich previews, breadcrumb history, drag into folders or manual order |
| Search with preview | Core **Search**; enhanced search and preview usually need plugins | ✅ **Search** — Tantivy BM25 + Nucleo fuzzy matching, rendered preview pane, cross-leaf hit highlighting (Markdown, Canvas, drawings, Kanban, PDF, Office, plugin leaves), Find & Replace |

`❌` marks a workflow that needs a community plugin or extra install; `✅` marks what ships in Basalt. Basalt does not run arbitrary Obsidian community plugins — its plugin system is sandboxed WASM ([below](#plugins-without-the-trust-fall)). Templater parity covers template variables and date formatting, not arbitrary JavaScript Templater scripts.

---

## See it in action

| Editor & workspace | Knowledge graph |
| :---: | :---: |
| <img src="docs/screenshots/workspace.png" alt="Basalt split workspace with frontmatter properties and live preview"> | <img src="docs/screenshots/graph.png" alt="Basalt WebGL2 knowledge graph with filter controls"> |
| *Frontmatter properties and live preview in a split workspace* | *Notes laid out in WebGL2 with live filters* |

| Search with rendered preview | Bases — table view |
| :---: | :---: |
| <img src="docs/screenshots/search.png" alt="Basalt search modal with query results and a rendered note preview beside them"> | <img src="docs/screenshots/bases.png" alt="Basalt Bases table view with properties, filters and summaries"> |
| *Full-text hits on the left, a full reading-mode preview on the right* | *Native `.base` table over Markdown/YAML — no database file* |

| Kanban board | Full event Calendar |
| :---: | :---: |
| <img src="docs/screenshots/kanban.png" alt="Basalt native Kanban board stored as a Markdown file"> | <img src="docs/screenshots/calendar.png" alt="Basalt full event Calendar with Month, Week, Day and Events tabs, week numbers and sample events"> |
| *`.kanban.md` board with Obsidian-format files* | *Native event Calendar: Month / Week / Day / Events views, week numbers, Done and New* |

<details>
<summary><strong>Theme gallery</strong> — 39 themes, same vault, one attribute change</summary>

| Catppuccin Mocha | Tokyo Night | Obsidian Baseline |
| :---: | :---: | :---: |
| <img src="docs/theme-matrix/catppuccin-mocha.png" alt="Catppuccin Mocha theme"> | <img src="docs/theme-matrix/tokyo-night-light.png" alt="Tokyo Night Light theme"> | <img src="docs/theme-matrix/obsidian-baseline-dark.png" alt="Obsidian baseline dark theme"> |

Full matrix: [`docs/theme-matrix/`](docs/theme-matrix). Themes are generated from an OKLCH seed engine with build-time contrast and surface-depth gates ([theme docs](packages/theme/README.md)).

</details>

Screenshots are reproducible from an isolated dev instance with [`readme-shots.ts`](scripts/agent/scenarios/readme-shots.ts) and [`readme-tour-shots.ts`](scripts/agent/scenarios/readme-tour-shots.ts).

---

## Also built in

| Area | What you get |
| :--- | :--- |
| **Editor & writing** | One CodeMirror 6 renderer for live preview, reading, source, search preview and PDF export. Single-pass syntax work, frontmatter Properties, tables, callouts, footnotes, math, Mermaid, note embeds, Find & Replace, spellcheck. |
| **Graph** | Rust force layout + WebGL2 GPU renderer; global and local graphs, tag/property/folder filters, color groups, orphans, directional arrows, drag physics. Designed for 25k-node vaults (ADR-0148; final verification archive pending). |
| **Workspace** | Recursive splits, tabs, stacked tabs, side docks, workspace presets (default / writing / review / split), 233-command palette, Quick Switcher, bookmarks, recents, file recovery. |
| **Themes & input** | 39 themes from an OKLCH seed engine with contrast and depth gates; live switching with no remount; theme-matched drawing canvas; Markdown/HTML/asset/widget paste pipeline; reusable property and attachment policies. |
| **Verification tooling** | Reproducible benchmark surfaces, paired scorecards and an agent inspection layer built into dev/bench builds — the evidence behind the claims here. |

---

## Why it runs fast

| Layer | How Basalt does it |
| :--- | :--- |
| **Editor** | One Lezer grammar and one CM6 renderer for live, reading, source, search preview and PDF. A window-scoped single-walk decoration pipeline caches sets and maps ordinary edits through `ChangeDesc`; viewport-bounded parsing and idle catch-up keep per-keystroke work independent of note length ([ADR-0026](docs/adr/editor/0026-syntax-registry.md), [ADR-0120](docs/adr/editor/0120-two-tier-live-preview-and-fold-floor.md), [ADR-0122](docs/adr/editor/0122-cached-preview-decorations.md), [ADR-0123](docs/adr/editor/0123-viewport-bounded-syntax-parse.md)). |
| **Data & wire** | Native Rust domain crates behind Node-API. The v5 direct wire sends binary note bundles, a versioned columnar `VaultTreeIndex`, and fences events with `(coreInstanceId, vaultEpoch)` ([ADR-0153](docs/adr/vault-runtime/0153-v5-direct-wire-lifecycle-and-columnar-tree.md)). |
| **Search & queries** | Tantivy BM25 full-text + Nucleo fuzzy matching; DQL and Bases execute in Rust with source push-down, projection analysis, Schwartzian sorting and bounded top-K heaps ([ADR-0006](docs/adr/search/0006-search-engine.md), [ADR-0020](docs/adr/native-features/0020-dql-engine.md)). |
| **Graph** | Native Rayon force simulation in the core process with a WebGL2 renderer; layout and filtering stay off the main thread ([ADR-0148](docs/adr/spatial-views/0148-native-graph-session.md)). |
| **State & persistence** | Plain Markdown on disk is truth. redb `WorkspaceDb` owns vault state; the renderer pulls on read and keeps no generic mirror stores ([ADR-0152](docs/adr/cache-storage/0152-workspacedb-persistence-authority.md)). |

System ownership map: [`ARCHITECTURE.md`](ARCHITECTURE.md) · decisions: [`docs/adr/`](docs/adr/README.md) · vocabulary: [`GLOSSARY.md`](GLOSSARY.md).

---

## Plugins without the trust fall

Obsidian community plugins are arbitrary JavaScript. Basalt's plugin system uses a versioned **WIT component model** with a capability manifest: a guest declares exactly what it needs (`vault:read`, `vault:write`, `storage:kv`, `net:http`, `ui:register`, …) and the host enforces it at the seam.

- Sandboxed `wasm32-wasip2` guests in **wasmtime** with epoch interruption and per-store memory limits.
- Capability-gated host functions and sandboxed iframe UI for plugin leaves.
- Example guests in [`apps/plugins/examples/`](apps/plugins/examples): Clipper (web/YouTube clipping), Views, Metrics, Pomodoro, Leaf Lab.
- Discovery only under `<vault>/.basalt/plugins/<id>/`; version and capability mismatches fail closed.

This is a different tradeoff from Obsidian's catalogue: safer by construction, with a smaller plugin ecosystem today. Read the [plugin SDK and host guide](apps/plugins/README.md).

---

## Performance, measured

**The bar:** sub-16 ms typing feel, TTI under 800 ms and fast search on 25,000 notes — checked against dated archives rather than a stopwatch in a small vault. The harness records every surface (editor typing, note open, search, graph, canvas, drawing, theme and memory), with paired scorecards, falsification probes and claimed evidence tags ([methodology](docs/conventions/performance-work.md)).

| Surface (25k notes) | Archived evidence |
| :--- | :--- |
| **TTI (webview)** | Stage 4 final run: `602.8–688.9 ms`, inside the `<800 ms` target. Latest post-remediation run: mixed `680.4–1020.8 ms` (one off-workspace vsync wait) — quoted verbatim, not cherry-picked. |
| **Binary note open** | `open_note_bundle` 1.59 MB mean `10.88–10.95 ms` in the latest archive. |
| **Tree decode + install** | `refreshVaultTree()` mean `51.35–51.94 ms`; post-GC heap delta `+2.537 MiB` after one refresh. |
| **Editor typing** | Latest archive: dispatch p95 improved on 7/9 rows against the prior run, while structural-cost cells worsened on 8/45 — a recorded **trade**, not an improvement claim. Some gates remain open. |
| **Graph** | Phase-1 release bench: `13.57–13.95 ms/step` at 25k nodes (~180k edges); ADR-0148 final verification archive is pending. |
| **DQL** | Guide targets at 25k: `≤5 ms` scan/filter, `≤4 ms` sort+limit, `≤15 ms` flatten/group. |

**No measured Obsidian head-to-head benchmark is committed in this repo yet**, so no “N× faster than Obsidian” number is printed here. The structural reasons are above; the raw snapshots and their honest trade-offs are in [`docs/benchmarks/README.md`](docs/benchmarks/README.md).

---

## Compatibility and honest limits

**Reads and writes:**

- Markdown notes, `[[wikilinks]]`, `[[note|aliases]]`, embeds, `#tags`, YAML frontmatter;
- JSON Canvas 1.0 `.canvas` files — bidirectional compatibility with Obsidian Canvas;
- Obsidian Kanban `.kanban.md` boards (`kanban-plugin: board` / `list` / `table`);
- Excalidraw `.excalidraw` / `.excalidraw.md` drawings;
- Dataview-syntax code fences (`dataview` / `dql`) and `.base` documents;
- `.obsidian/bookmarks.json` and `.obsidian/hotkeys.json` where supported, alongside Basalt's own `.basalt/*`.

**Not claimed:**

- Full compatibility with every Obsidian community plugin or theme — arbitrary Obsidian JS plugins do not run. Basalt has its own sandboxed WASM plugin host.
- Templater's arbitrary JavaScript templating; native templates cover variables and date formatting.
- Real-time collaboration, hosted sync or mobile apps. Basalt is a desktop app for Linux, macOS and Windows.
- A measured Obsidian head-to-head performance win — not yet archived.

Obsidian is a separate product; Basalt is not affiliated with, endorsed by, or a clone of Obsidian.

---

## Install

**Prebuilt** Linux, macOS and Windows assets are attached to each [GitHub release](https://github.com/PranavKumar9529desai/Basalt/releases/latest), produced by [`release.yml`](.github/workflows/release.yml) when a `v*` tag is pushed.

**From source** — one supported path:

```sh
bun run install:local
```

It rebuilds the native addon, renderer and host in production mode, packages the installable tree, and installs only the tree it just produced — to `~/.local/lib/basalt/app`, with a launcher at `~/.local/bin/basalt`. The command gates on the authoritative typecheck and on generated inputs being current.

Prerequisites: **Bun** (CI pins 1.4.2), a **stable Rust toolchain**, a **C toolchain** for the Node-API addon, and on Linux **fontconfig/freetype headers** plus **`patchelf`** when packaging an AppImage. The full gate chain and artifact layout are in [`docs/conventions/release-path.md`](docs/conventions/release-path.md).

For development: `bun install`, then `bun run dev` for the Electron harness.

---

## First five minutes

1. Launch `basalt`, then open an existing folder as a vault — or create a note with <kbd>Cmd/Ctrl</kbd>+<kbd>N</kbd>.
2. Press <kbd>Cmd/Ctrl</kbd>+<kbd>O</kbd> for Quick Switcher or <kbd>Cmd/Ctrl</kbd>+<kbd>P</kbd> for the command palette — every command and setting is reachable from there.
3. Press <kbd>Cmd/Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> for full-text search with the rendered preview pane; <kbd>Cmd/Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd> for a new drawing.
4. Link notes with `[[wikilinks]]`; open Graph, Backlinks or Tags from the side dock.
5. Put a query in a code fence to get a live table or task list:

````markdown
```dataview
TABLE file.folder AS Folder, status AS Status
FROM #project
WHERE status != "done"
SORT file.name
```
````

Try a `.base` with `bases: create`, a `.kanban.md` board, or a task query with a `tasks` code fence. The full default key map is in [`default-keybindings.ts`](packages/commands/src/default-keybindings.ts); the command catalog is [`commands.json`](packages/commands/src/commands.json).

---

## Documentation and contributing

- **User guides:** [DQL](apps/docs-web/src/content/docs/guides/dql/overview.mdx) · [Bases](apps/docs-web/src/content/docs/guides/bases.mdx) · [Search](apps/docs-web/src/content/docs/guides/search.md) · [Tasks](apps/docs-web/src/content/docs/guides/tasks/format.mdx) · [Kanban](apps/docs-web/src/content/docs/guides/kanban.mdx) · [Calendar](apps/docs-web/src/content/docs/guides/calendar.mdx) · [Templates](apps/docs-web/src/content/docs/guides/templates.mdx) · [Graph](apps/docs-web/src/content/docs/guides/graph.mdx) · [Canvas](apps/docs-web/src/content/docs/guides/canvas.md) · [Drawing](apps/docs-web/src/content/docs/guides/drawing.md) · [Folder view](apps/docs-web/src/content/docs/guides/folder-view.md) · [Export](apps/docs-web/src/content/docs/guides/export.md)
- **Reference:** [DQL syntax](apps/docs-web/src/content/docs/reference/dql-syntax.md) · [Task queries](apps/docs-web/src/content/docs/reference/task-queries.md) · [Commands](apps/docs-web/src/content/docs/reference/commands.md) · [Settings](apps/docs-web/src/content/docs/reference/settings.md)
- **Architecture:** [`ARCHITECTURE.md`](ARCHITECTURE.md) · [`docs/adr/`](docs/adr/README.md) · [`CONVENTIONS.md`](CONVENTIONS.md) · [`GLOSSARY.md`](GLOSSARY.md) · [Plugins](apps/plugins/README.md) · [Benchmarks](docs/benchmarks/README.md)

PRs are welcome; bugs, feature requests and questions go to [GitHub Issues](https://github.com/PranavKumar9529desai/Basalt/issues). Contributor rules, verification branches and the finish contract are in [`AGENTS.md`](AGENTS.md).

```sh
bun install                              # workspace deps
bun run lint                             # oxlint + architecture, budget, doc and token gates
bun run test:bounded -- <paths>          # exactly the touched test files
bun run test:affected                    # impacted suites in your push range
bun run --cwd apps/desktop typecheck     # TypeScript check
bun run dev                              # Electron dev harness
bun run agent:doctor                     # is the app inspection tool layer usable?
```

CI owns the one authoritative full suite (see [`docs/conventions/testing.md`](docs/conventions/testing.md#140-verification-branches)). No `Co-Authored-By` or auto-generated trailers in commit messages.

---

## Community

- [GitHub Issues](https://github.com/PranavKumar9529desai/Basalt/issues) — bugs, feature requests, questions
- [Releases](https://github.com/PranavKumar9529desai/Basalt/releases) — changelog and downloads
- [Contributing](#documentation-and-contributing) — [`AGENTS.md`](AGENTS.md)

---

## Acknowledgements

Basalt is built on open-source work, including
[Excalidraw](https://excalidraw.com), [CodeMirror 6](https://codemirror.net),
[Tantivy](https://github.com/quickwit-oss/tantivy), [Nucleo](https://github.com/helix-editor/nucleo),
[Electron](https://www.electronjs.org), [React](https://react.dev) (quarantined vendor islands only),
[wasmtime](https://wasmtime.dev), [napi-rs](https://napi.rs), [FullCalendar](https://fullcalendar.io),
[XYFlow](https://reactflow.dev) and [TypeScript](https://www.typescriptlang.org). See
[`apps/plugins/README.md`](apps/plugins/README.md) and [`ARCHITECTURE.md`](ARCHITECTURE.md).

Basalt keeps **Obsidian's open Markdown/Canvas file format** and is inspired by Obsidian's local-first workflow. **Obsidian is a separate product; Basalt is not affiliated with, endorsed by, or a clone of Obsidian.** Obsidian-format interoperability is called out specifically above; nothing here implies full parity.

---

## License

MIT — see [`LICENSE`](LICENSE).
