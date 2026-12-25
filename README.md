<p align="center">
  <img src="assets/branding/basalt-banner.png" alt="Basalt — local-first, Obsidian-compatible Markdown workspace" width="100%">
</p>

<p align="center">
  <a href="https://github.com/PranavKumar9529desai/Basalt/actions/workflows/ci.yml"><img src="https://github.com/PranavKumar9529desai/Basalt/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/PranavKumar9529desai/Basalt/releases/latest"><img src="https://img.shields.io/github/v/release/PranavKumar9529desai/Basalt" alt="Latest release"></a>
  <a href="https://github.com/PranavKumar9529desai/Basalt/stargazers"><img src="https://img.shields.io/github/stars/PranavKumar9529desai/Basalt?style=flat-square" alt="Stars"></a>
  <img src="https://img.shields.io/badge/platforms-Linux%20%7C%20macOS%20%7C%20Windows-informational" alt="Platforms">
</p>

<p align="center">
  <strong>Local-first, Obsidian-compatible Markdown workspace. Native Rust speed.</strong>
</p>

Basalt is a desktop knowledge workspace for people whose notes have outgrown a
text editor. Your vault is a plain folder of **Markdown files on disk** — no
account, no sync service, no cloud. It speaks **Obsidian's file format and
workflows** so you can open your existing vault, and the expensive work —
parsing, indexing, search, queries, graph layout — runs in native **Rust**, not
in the renderer's JavaScript. Basalt is an independent project, not affiliated
with or endorsed by Obsidian.

**Status:** pre-1.0, actively developed. Latest published release is
[v0.9.0](https://github.com/PranavKumar9529desai/Basalt/releases/latest); `main`
may be ahead of it. Build from source to run the newest code.

## Table of contents

- [See it in action](#see-it-in-action)
- [Why Basalt](#why-basalt)
- [Obsidian compatibility](#obsidian-compatibility)
- [Native, no-plugin features](#native-no-plugin-features)
- [What's inside](#whats-inside)
- [Install](#install)
- [First five minutes](#first-five-minutes)
- [Performance, measured](#performance-measured)
- [For contributors](#for-contributors)
- [Documentation map](#documentation-map)
- [Community](#community)
- [Acknowledgements](#acknowledgements)
- [License](#license)

---

## See it in action

| Editor & workspace | Knowledge graph |
| :---: | :---: |
| <img src="docs/screenshots/workspace.png" alt="Basalt split workspace with frontmatter properties and live preview"> | <img src="docs/screenshots/graph.png" alt="Basalt WebGL knowledge graph with filter controls"> |
| *Frontmatter properties and live preview in a split workspace* | *Thousands of notes laid out in WebGL2, with live filters* |

<details>
<summary><strong>Theme gallery</strong> — the same vault, different themes</summary>

| Catppuccin Mocha | Tokyo Night | Obsidian Baseline |
| :---: | :---: | :---: |
| <img src="docs/theme-matrix/catppuccin-mocha.png" alt="Catppuccin Mocha theme"> | <img src="docs/theme-matrix/tokyo-night-light.png" alt="Tokyo Night Light theme"> | <img src="docs/theme-matrix/obsidian-baseline-dark.png" alt="Obsidian baseline dark theme"> |

Full matrix: [`docs/theme-matrix/`](docs/theme-matrix).

</details>

The screenshots above are reproducible from a dev instance with
[`scripts/agent/scenarios/readme-shots.ts`](scripts/agent/scenarios/readme-shots.ts)
and [`theme-matrix.ts`](scripts/agent/scenarios/theme-matrix.ts).

---

## Why Basalt

- **Local-first by design.** Your vault is a folder of files on disk. No
  account, no sync service, no cloud dependency. Delete the app and your notes
  are still just Markdown.
- **Fast on big vaults.** Parsing, indexing, search, query execution, task
  grammar and graph layout run in native Rust, not in JavaScript on the UI
  thread. The expensive work that makes large Obsidian vaults lag is kept off
  the hot path. See [Performance, measured](#performance-measured).
- **Obsidian-compatible.** Keeps Obsidian's open file format and workflows;
  opens your existing vault. See [Obsidian compatibility](#obsidian-compatibility).
- **No-plugin features.** Excalidraw drawings, Dataview-syntax queries, Kanban,
  calendar and daily notes are built in and native — nothing to install, no JS
  plugin on the hot path. See [Native, no-plugin features](#native-no-plugin-features).
- **Extensible.** Sandboxed WASM plugins with capability manifests — a plugin
  only gets what it declares. See [`apps/plugins/README.md`](apps/plugins/README.md).
- **Inspectable.** The editor exposes an agent tool layer and reproducible
  25,000-note benchmark suites, so performance claims can be checked rather
  than trusted.

**Not a fit if** you need real-time team collaboration, hosted sync, mobile
apps, or full compatibility with every Obsidian community plugin and theme.

---

## Obsidian compatibility

Basalt is an independent, local-first Markdown workspace that keeps
**Obsidian's file format and workflows**. It is not Obsidian, not affiliated
with Obsidian, and does not claim every Obsidian plugin works.

**Specifically compatible** (read in this repo):

- plain Markdown notes, `[[wikilinks]]`, `[[note|aliases]]`, embeds, `#tags`,
  YAML frontmatter;
- JSON Canvas `.canvas` files — "100% bi-directional compatibility with Obsidian
  Canvas files";
- Kanban-format `.kanban.md` boards — `kanban-plugin: basic`, "100%
  interoperability with the Obsidian Kanban plugin";
- `.excalidraw` (and `.excalidraw.md`) drawings;
- **Dataview**-syntax queries — Basalt's native DQL is "compatible with Obsidian
  Dataview syntax", ` ```dataview ` / ` ```dql ` fences, `TABLE` / `LIST` /
  `TASK`, `FROM` / `WHERE` / `FLATTEN` / `GROUP BY` / `SORT`, aggregates, and
  `.base` views;
- `.obsidian/bookmarks.json` and `.obsidian/hotkeys.json` alongside Basalt's own
  `.basalt/*`, where supported.

**Not claimed:** full Obsidian plugin ecosystem, every community plugin, every
theme, or every sync feature. Basalt has its own sandboxed WASM plugin system.

**Why speed differs.** Indexing, search and query execution run in native Rust
(Tantivy BM25 over memory-mapped indexes) instead of in renderer JavaScript,
which is the structural reason large-vault indexing and search can outpace
Obsidian. Basalt's own measured numbers are in
[Performance, measured](#performance-measured). **No measured Obsidian
head-to-head benchmark is committed in this repo yet**, so no "N× faster than
Obsidian" figure is printed here.

---

## Native, no-plugin features

Built in — no separate plugin install, no JS on the hot path:

| Feature | What it gives you | Guide |
| --- | --- | --- |
| **Excalidraw drawing** | Native drawings saved as `.excalidraw` / `.excalidraw.md`, theme-matched canvas, text extraction for search, <kbd>Cmd/Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd> for a new drawing | [Drawing](apps/desktop/src/renderer/features/drawing/README.md) · [Canvas](apps/docs-web/docs/guides/canvas.md) |
| **Dataview / DQL** | Native query engine compatible with Obsidian Dataview syntax; `TABLE` / `LIST` / `TASK`, aggregates, `.base` views; Rust, sub-5 ms on 25k+ notes | [DQL overview](apps/docs-web/docs/guides/dql/overview.md) · [Syntax](apps/docs-web/docs/reference/dql-syntax.md) |
| **Kanban** | Native boards, Obsidian-format `.kanban.md`, drag-and-drop, view toggle, `kanban-plugin: basic` | [Kanban](apps/docs-web/docs/guides/kanban.md) |
| **Calendar** | Native calendar view, activity dots, scheduled-task markers, `.ics` import | [Calendar](apps/docs-web/docs/guides/calendar.md) |
| **Daily notes** | Native daily notes; `Open today's daily note`; configurable folder, `YYYY-MM-DD` format, daily-note template; calendar integration | [Calendar & daily notes](apps/docs-web/docs/guides/calendar.md) |
| **Tasks** | Checkboxes, priorities, dates, recurrence, task queries with interactive rows | [Tasks](apps/docs-web/docs/guides/tasks/format.md) · [Query syntax](apps/docs-web/docs/reference/task-queries.md) |
| **Graph** | Force-directed wikilink/tag graph in WebGL2, backlinks, outgoing links | [Graph](apps/docs-web/docs/guides/graph.md) |

---

## What's inside

| Area | What it gives you | Guide |
| --- | --- | --- |
| **Editor** | CodeMirror 6 live preview and reading mode, frontmatter widgets, block widgets, folding, spellcheck, task keys | [Architecture map](ARCHITECTURE.md) · [Editor architecture](apps/docs-web/docs/architecture/layers.md) |
| **Tasks** | Checkbox signifiers, priorities, dates, recurrence, task queries | [Tasks](apps/docs-web/docs/guides/tasks/format.md) · [Query syntax](apps/docs-web/docs/reference/task-queries.md) |
| **DQL & Bases** | Native Dataview Query Language + `.base` views | [DQL syntax](apps/docs-web/docs/reference/dql-syntax.md) |
| **Graph** | Force-directed wikilink/tag graph, WebGL2, backlinks, outgoing links | [Graph](apps/docs-web/docs/guides/graph.md) |
| **Canvas & Drawing** | JSON Canvas 1.0 boards + native Excalidraw, searchable | [Canvas](apps/docs-web/docs/guides/canvas.md) |
| **Kanban & Calendar** | Obsidian-format boards + native calendar/daily notes, `.ics` import | [Kanban](apps/docs-web/docs/guides/kanban.md) · [Calendar](apps/docs-web/docs/guides/calendar.md) |
| **Search** | Tantivy BM25 full-text + fuzzy filename, frontmatter-aware | [Search](apps/docs-web/docs/guides/search.md) |
| **Assets & export** | Attachments, lightbox, media policy, templates, PDF export | [Templates](apps/docs-web/docs/guides/templates.md) · [Export](apps/docs-web/docs/guides/export.md) |
| **Workspace** | Panes, tab strips, side docks, layout normalizer | [Glossary](GLOSSARY.md) |
| **Plugins** | Sandboxed WASM component-model guests, capability manifests, wasmtime host | [Plugins](apps/plugins/README.md) |
| **Themes & commands** | Token-driven theming, one command registry, one keybinding grammar | [Styling](apps/docs-web/docs/architecture/styling.md) · [Commands](apps/docs-web/docs/reference/commands.md) |

A complete feature index is in the [documentation site](apps/docs-web/docs/intro.md).

---

## Install

**Prebuilt** Linux, macOS and Windows assets are attached to each
[GitHub release](https://github.com/PranavKumar9529desai/Basalt/releases/latest),
produced by [`release.yml`](.github/workflows/release.yml) when a `v*` tag is pushed.

**From source** — one supported path:

```sh
bun run install:local
```

It rebuilds the native addon, renderer and host in production mode, repackages
the installable tree, and installs **only the tree it just produced** — to
`~/.local/lib/basalt/app`, with a launcher at `~/.local/bin/basalt`. The command
gates on the authoritative typecheck and on generated inputs being current.
Bench and debug builds are for measurement only; they never produce an installed
binary.

Prerequisites: **Bun** (CI pins 1.4.2), a **stable Rust toolchain**, a **C
toolchain** for the Node-API addon, and on Linux **fontconfig/freetype headers**
plus `patchelf` when packaging an AppImage. The full gate chain and artifact
layout are in [`docs/conventions/release-path.md`](docs/conventions/release-path.md).

---

## First five minutes

1. Launch `basalt` (or run `bun run dev` for the development harness).
2. Open a folder as a vault, or create a note with <kbd>Cmd/Ctrl</kbd>+<kbd>N</kbd>.
3. Press <kbd>Cmd/Ctrl</kbd>+<kbd>P</kbd> for the command palette — every command
   and setting is reachable from there.
4. Link notes with `[[wikilinks]]`; open graph, backlinks and outgoing-links to
   see connections.
5. Put a query in a code fence to get a live table or task list:

````markdown
```dataview
TABLE file.folder AS Folder, status AS Status
FROM #project
WHERE status != "done"
SORT file.name
```
````

Default keys: <kbd>Cmd/Ctrl</kbd>+<kbd>P</kbd> palette,
<kbd>Cmd/Ctrl</kbd>+<kbd>N</kbd> new file,
<kbd>Cmd/Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd> new drawing,
<kbd>Esc</kbd> close modal. The full set lives in
[`default-keybindings.ts`](packages/commands/src/default-keybindings.ts) and the
command catalog in [`commands.json`](packages/commands/src/commands.json).

---

## Performance, measured

Basalt's bar: **sub-16 ms typing, <800 ms TTI, <150 ms search on 5k notes**.
Every change that can move it is compared against a committed **25,000-note**
snapshot, with attribution and structural counters rather than a stopwatch in a
small vault. Archived runs include a **10/10-surface** 25k pass, a
25k editor-isolation runner, and TTI on a 954-note vault; **some latency gates
remain open and are reported as such** in the archive.

**Indexing & search speed.** Parsing, indexing, full-text search (Tantivy BM25
over memory-mapped indexes), DQL and graph layout run in native Rust, off the UI
thread, with batched IPC and virtualized lists. That is the structural reason
large-vault indexing and search can outpace Obsidian. **Honest scope:** the
committed benchmarks are Basalt's own numbers; **no measured Obsidian head-to-head
is in this repo yet**, and no absolute "no lag" claim is made.

See [`docs/benchmarks/README.md`](docs/benchmarks/README.md) for the snapshot
index, the [one-command isolation runner](docs/benchmarks/editor-isolation-run.md),
and [`docs/conventions/performance-work.md`](docs/conventions/performance-work.md)
for the rules governing falsification probes and claims. Performance claims can
be checked rather than trusted.

---

## For contributors

**How it fits together.** The always-loaded system map is
[`ARCHITECTURE.md`](ARCHITECTURE.md) (boot/vault lifecycle, `BasaltHost`,
vault runtime / `App` hub, imperative workspace, data flow, persistence
tiers, Rust invariants). Dependencies point down only; no cycles.

```
apps/desktop/src/renderer/
├── main.ts      pure-TS entry; boot and navigation are state-driven (no router)
├── app-shell/   BasaltHost, vault-runtime wiring, imperative chrome, registrations
├── shared/      cross-feature orchestration + headless App hub (shared/app)
├── features/    one folder per domain; runtime.ts + index.ts are its public surface
└── (packages/ sit at the repo root: app-api, ui, editor, platform, icons, utils, …)

crates/              Rust domain engines (parser, vault, search, tables, graph, task, ...)
crates/basalt-napi   Node-API host binding; endpoint manifest + command router
apps/plugins/        WASM SDK, wasmtime host, template, examples
```

Editor, search and indexing stay in Rust; the renderer pulls through the
generated endpoint tables/hub, virtualizes long lists and loads heavy leaf
runtimes dynamically. Architectural decisions are recorded in
[`docs/adr/`](docs/adr/README.md); reserved vocabulary in
[`GLOSSARY.md`](GLOSSARY.md); binding rules in [`CONVENTIONS.md`](CONVENTIONS.md).

**Contributing.** PRs are welcome. Contributor rules, verification branches and
the finish contract for delegated work are in [`AGENTS.md`](AGENTS.md). Run
`bun install`, `bun run lint`, `cd apps/desktop && bun run typecheck`, and
`bun run test:bounded -- <paths>` for touched test files. CI owns the one
authoritative full suite (see
[`docs/conventions/testing.md`](docs/conventions/testing.md#140-verification-branches)).
Ask questions in [GitHub Issues](https://github.com/PranavKumar9529desai/Basalt/issues).
No `Co-Authored-By` or auto-generated trailers in commit messages.

```sh
bun install                          # workspace deps
bun run lint                         # oxlint + architecture, budget, doc and token gates
bun run test:bounded -- <paths>      # agent changes: exactly the touched test files
bun run test:affected                # impacted suites in your push range
bun run --cwd apps/desktop typecheck # TypeScript check (tsrs, ~2s)
bun run dev                          # Electron dev harness
bun run agent:doctor                 # is the app inspection tool layer usable?
```

---

## Documentation map

[Guides](apps/docs-web/docs/guides) ·
[Reference](apps/docs-web/docs/reference) ·
[Architecture](ARCHITECTURE.md) ·
[ADR index](docs/adr/README.md) ·
[Glossary](GLOSSARY.md) ·
[Benchmarks](docs/benchmarks/README.md) ·
[Release path](docs/conventions/release-path.md) ·
[Issues](https://github.com/PranavKumar9529desai/Basalt/issues)

---

## Community

- [GitHub Issues](https://github.com/PranavKumar9529desai/Basalt/issues) — bugs, feature requests, questions
- [Releases](https://github.com/PranavKumar9529desai/Basalt/releases) — changelog and downloads
- [Contributing](#for-contributors) — [`AGENTS.md`](AGENTS.md)

---

## Acknowledgements

Basalt is built on open-source work, including
[Excalidraw](https://excalidraw.com), [CodeMirror 6](https://codemirror.net),
[Tantivy](https://github.com/quickwit-oss/tantivy),
[Electron](https://www.electronjs.org), [React](https://react.dev),
[wasmtime](https://wasmtime.dev), [napi-rs](https://napi.rs) and
[TypeScript](https://www.typescriptlang.org). See
[`apps/plugins/README.md`](apps/plugins/README.md).

Basalt keeps **Obsidian's open Markdown/Canvas file format** and is inspired by
Obsidian's local-first workflow. **Obsidian is a separate product; Basalt is not
affiliated with, endorsed by, or a clone of Obsidian.** Obsidian-format interop
is called out specifically above; nothing here implies full parity.

---

## License

<!-- TODO(license): no LICENSE file is tracked at the repo root and root
     package.json has no `license` field (apps/desktop/package.json says MIT).
     Add a root LICENSE (SPDX id) + package `license` fields, then replace this
     section with the real license name + owner. GitHub best practices:
     https://docs.github.com/en/repositories/creating-and-managing-repositories/best-practices-for-repositories -->

**License status:** not yet formally specified at the repo root. `apps/desktop`
declares `"license": "MIT"` in its `package.json`, but no `LICENSE` file is
tracked. Until a root license is added, treat licensing as **undecided** and do
not assume reuse rights. (Flagged, not silently claimed.)
