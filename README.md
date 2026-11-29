<p align="center">
  <img src="assets/branding/basalt-banner.png" alt="Basalt — local-first Markdown workspace" width="100%">
</p>

<p align="center">
  <a href="https://github.com/PranavKumar9529desai/Basalt/actions/workflows/ci.yml"><img src="https://github.com/PranavKumar9529desai/Basalt/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/PranavKumar9529desai/Basalt/releases/latest"><img src="https://img.shields.io/github/v/release/PranavKumar9529desai/Basalt" alt="Latest release"></a>
  <a href="https://github.com/PranavKumar9529desai/Basalt/stargazers"><img src="https://img.shields.io/github/stars/PranavKumar9529desai/Basalt?style=flat-square" alt="Stars"></a>
  <img src="https://img.shields.io/badge/platforms-Linux%20%7C%20macOS%20%7C%20Windows-informational" alt="Platforms">
</p>

<p align="center">
  <strong>Local-first Markdown workspace. Obsidian-class features, native speed.</strong><br>
  Wikilinks, live preview, DQL queries, a WebGL knowledge graph, canvas, boards and tasks —
  backed by Rust and running on your machine.
</p>

---

## See it in action

| Editor & workspace | Knowledge graph |
| :---: | :---: |
| <img src="docs/screenshots/workspace.png" alt="Basalt editor with frontmatter properties, live preview and a task list"> | <img src="docs/screenshots/graph.png" alt="Basalt WebGL knowledge graph with filter controls"> |
| *Frontmatter properties, live preview, callouts and tasks in one pane* | *Thousands of notes laid out in WebGL2, with live filters* |

<details>
<summary><strong>Theme gallery</strong> — the same vault, different SAT token themes</summary>

| Catppuccin Mocha | Tokyo Night | Obsidian Baseline |
| :---: | :---: | :---: |
| <img src="docs/theme-matrix/catppuccin-mocha.jpg" alt="Catppuccin Mocha theme"> | <img src="docs/theme-matrix/tokyo-night-light.jpg" alt="Tokyo Night Light theme"> | <img src="docs/theme-matrix/obsidian-baseline-dark.jpg" alt="Obsidian baseline dark theme"> |

Full matrix: [`docs/theme-matrix/`](docs/theme-matrix).
</details>

---

## Why Basalt

Basalt is a desktop knowledge workspace for people whose vaults outgrow a text editor. It
keeps Obsidian's file format and workflows — Markdown notes, `[[wikilinks]]`, YAML
frontmatter, JSON Canvas, kanban boards, Excalidraw drawings, Dataview-style queries — while
moving the expensive work into native engines.

- **Local-first by design.** Your vault is a folder of files on disk. No account, no sync
  service, no cloud dependency.
- **Native core.** Parsing, indexing, search, DQL execution, graph layout and task grammar
  live in Rust crates, not in the renderer. See [`crates/README.md`](crates/README.md).
- **Built for big vaults.** Benchmarks run against 25,000-note fixtures; results are archived
  with their traces instead of being quoted from memory. See
  [`docs/benchmarks/README.md`](docs/benchmarks/README.md).
- **Inspectable.** The editor exposes an agent tool layer and reproducible 25k suites, so
  performance claims can be checked rather than trusted.
- **Extensible.** Sandboxed WASM plugins with capability manifests — a plugin only gets what
  it declares. See [`apps/plugins/README.md`](apps/plugins/README.md).

**Status:** pre-1.0, actively developed. Latest published release is
[v0.9.0](https://github.com/PranavKumar9529desai/Basalt/releases/latest); `main` may be ahead
of it. Build from source to run the newest code.

---

## Install

There is one supported path from source:

```sh
bun run install:local
```

It rebuilds the native addon, renderer and host in production mode, repackages the installable
tree, and installs **only the tree it just produced** — to `~/.local/lib/basalt/app`, with a
launcher at `~/.local/bin/basalt`.

The command gates on the authoritative typecheck and on generated inputs being current, so a
stale renderer or out-of-date command surface cannot be installed. Bench and debug builds are
for measurement only; they never produce an installed binary.

Prerequisites: Bun (CI pins 1.4.2), a stable Rust toolchain, a C toolchain for the Node-API
addon, and Linux fontconfig/freetype headers plus `patchelf` when packaging an AppImage.
The full gate chain and artifact layout are in
[`docs/conventions/release-path.md`](docs/conventions/release-path.md).

Prebuilt Linux, macOS and Windows assets are attached to each
[GitHub release](https://github.com/PranavKumar9529desai/Basalt/releases/latest), produced by
the [`release.yml`](.github/workflows/release.yml) workflow when a `v*` tag is pushed.

---

## First five minutes

1. Launch `basalt` (or run `bun run dev` for the development harness).
2. Open a folder as a vault, or create a note with <kbd>Cmd/Ctrl</kbd>+<kbd>N</kbd>.
3. Press <kbd>Cmd/Ctrl</kbd>+<kbd>P</kbd> for the command palette — every command and
   setting is reachable from there.
4. Link notes with `[[wikilinks]]`; open the graph, backlinks and outgoing-links views to see
   the connections.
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
[`default-keybindings.ts`](packages/commands/src/default-keybindings.ts) and the command
catalog in [`commands.json`](packages/commands/src/commands.json).

---

## What's inside

| Area | What it gives you | Guide |
| --- | --- | --- |
| **Editor** | CodeMirror 6 live preview and reading mode, frontmatter widgets, block widgets, folding, spellcheck, task list keys | [Editor architecture](apps/docs-web/docs/architecture/layers.md) |
| **Tasks** | Checkbox signifiers, priorities, dates, recurrence, task queries with interactive rows | [Tasks](apps/docs-web/docs/guides/tasks/format.md) · [Query syntax](apps/docs-web/docs/reference/task-queries.md) |
| **DQL & Bases** | `TABLE` / `LIST` / `TASK` queries, `FROM` / `WHERE` / `FLATTEN` / `GROUP BY` / `SORT`, aggregates, `.base` views | [DQL syntax](apps/docs-web/docs/reference/dql-syntax.md) |
| **Graph** | Force-directed wiki-link/tag graph rendered with WebGL2, backlinks and outgoing links | [Graph](apps/docs-web/docs/guides/graph.md) |
| **Canvas & Drawing** | JSON Canvas 1.0 boards and Excalidraw drawings with text extraction for search | [Canvas](apps/docs-web/docs/guides/canvas.md) |
| **Kanban & Calendar** | Obsidian-format boards and marker-note calendars with `.ics` import | [Kanban](apps/docs-web/docs/guides/kanban.md) · [Calendar](apps/docs-web/docs/guides/calendar.md) |
| **Search** | Tantivy BM25 full-text plus fuzzy filename search, frontmatter-aware | [Search](apps/docs-web/docs/guides/search.md) |
| **Assets & export** | Attachments, lightbox, media policy, templates and PDF export | [Templates](apps/docs-web/docs/guides/templates.md) · [Export](apps/docs-web/docs/guides/export.md) |
| **Workspace** | Panes, tab strips, side docks, sashes, self-healing layout normalizer | [Glossary](GLOSSARY.md) |
| **Plugins** | WASM component-model guests, capability manifests, sandboxed wasmtime host | [Plugins](apps/plugins/README.md) |
| **Themes & commands** | SAT design-token pipeline, one command registry, one keybinding grammar | [Styling](apps/docs-web/docs/architecture/styling.md) · [Commands](apps/docs-web/docs/reference/commands.md) |

A complete feature index is in the [documentation site](apps/docs-web/docs/intro.md).

---

## How it fits together

Dependencies point down only; there are no cycles.

```
apps/desktop/src/renderer/
├── routes/      one route; navigation is state-driven
├── app-shell/   layout and chrome glue, providers, registry mounts
├── shared/      cross-feature orchestration (2+ features)
├── features/    one folder per domain; index.ts is its public surface
└── packages/    primitives: props in, DOM out — no host runtime or state

crates/              Rust domain engines (parser, vault, search, tables, graph, task, ...)
crates/basalt-napi   Node-API bridge; generated host-command surface
apps/plugins/        WASM SDK, wasmtime host, template, examples
```

The Editor, Search and indexing paths stay in Rust; the renderer batches IPC calls,
virtualizes long lists and loads heavy leaf runtimes dynamically. Architectural decisions
(and their evidence requirements) are recorded in [`docs/adr/`](docs/adr/README.md); the
reserved vocabulary is in [`GLOSSARY.md`](GLOSSARY.md); the binding rules are in
[`CONVENTIONS.md`](CONVENTIONS.md).

---

## Performance, measured

The bar: **sub-16 ms typing, <800 ms TTI, <150 ms search on 5k notes**. Every change that
can move it is compared against a committed 25k-vault snapshot, with LoAF attribution and
structural counters rather than a stopwatch in a small vault. Recent archived runs include a
10/10-surface packaged 25k pass and a 25k editor-isolation runner; some latency gates remain
open and are reported as such in the archive.

See [`docs/benchmarks/README.md`](docs/benchmarks/README.md) for the snapshot index, the
[one-command isolation runner](docs/benchmarks/editor-isolation-run.md), and
[`docs/conventions/performance-work.md`](docs/conventions/performance-work.md) for the rules
governing falsification probes and claims.

---

## Contributing

```sh
bun install                          # workspace deps
bun run lint                         # oxlint + architecture, budget, doc and token gates
bun run test:bounded -- <paths>      # agent changes: exactly the touched test files
bun run test:affected                # tests in your push range
cd apps/desktop && bun run typecheck # authoritative TypeScript gate
bun run dev                          # Electron dev harness
bun run agent:doctor                 # is the app inspection tool layer usable?
```

CI owns the one authoritative full suite; agents run the bounded form. The split, the
opt-in guard and the verification branches are documented in
[`docs/conventions/testing.md`](docs/conventions/testing.md#140-verification-branches).
Contributor rules, including the finish contract for delegated work, are in
[`AGENTS.md`](AGENTS.md).

The screenshots above are reproducible from a dev instance with
[`scripts/agent/scenarios/readme-shots.ts`](scripts/agent/scenarios/readme-shots.ts).

---

## Documentation map

[Guides](apps/docs-web/docs/guides) ·
[Reference](apps/docs-web/docs/reference) ·
[Architecture](apps/docs-web/docs/architecture/layers.md) ·
[ADR index](docs/adr/README.md) ·
[Glossary](GLOSSARY.md) ·
[Benchmarks](docs/benchmarks/README.md) ·
[Release path](docs/conventions/release-path.md) ·
[Issues](https://github.com/PranavKumar9529desai/Basalt/issues)
