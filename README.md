# Basalt

Obsidian-class desktop Markdown workspace — Electron host + Rust core loaded
in-process via Node-API (`napi-rs`), React frontend.

## Architecture

Four layers, dependencies flow downward only. See [`AGENTS.md`](./AGENTS.md),
[`CONVENTIONS.md`](./CONVENTIONS.md) and [`GLOSSARY.md`](./GLOSSARY.md) for the
authoritative standards.

```
packages/              ← Primitives (no host runtime, no business state, no IPC)
├── ui/                 ← Visual component primitives + shadcn components (ADR-001)
├── editor/            ← CodeMirror 6 markdown editor extensions & theme
├── views/             ← View & leaf registries + leaf services (ADR-011)
├── commands/          ← CommandService — global command registry
├── keybindings/       ← KeybindingService — hotkey resolution + when clauses
├── theme/             ← --sat-* CSS token system & themes
├── graph/             ← WebGL2 graph renderer (ADR-014)
└── benchmarks/        ← Unified benchmark kernel + declarative specs (ADR-045)

apps/desktop/src/renderer/
├── features/          ← Business logic (vault, tabs, editor, search, settings, graph,
│                          canvas, drawing, kanban, tasks, templates, calendar, …)
├── shared/            ← Cross-feature orchestration
├── app-shell/         ← Layout composition (thin glue)
└── routes/            ← TanStack Router — exactly 1 route ("/")

crates/                ← Rust compute — 11 domain crates (see crates/README.md)
├── basalt-types/      ← Shared domain types (metadata, frontmatter, tasks, value, paths)
├── basalt-parser/     ← Zero-AST metadata scanning, frontmatter, link rewrite, DQL grammar
├── basalt-graph/      ← Wiki-link/tag note graph + force layout (ADR-014)
├── basalt-task/       ← Task line grammar (checkbox ⇄ status, priority, DQL signifiers)
├── basalt-vault/      ← In-memory vault, parallel indexing, binary cache, watcher, snapshots
├── basalt-tables/     ← DQL query execution + task queries (ADR-020/028)
├── basalt-search/     ← Tantivy full-text + Nucleo fuzzy search (ADR-006)
├── basalt-canvas/     ← JSON Canvas 1.0 format (standalone, ADR-028)
├── basalt-drawing/    ← Excalidraw file format (standalone, ADR-028)
├── basalt-kanban/     ← Obsidian kanban-plugin format (standalone, ADR-042)
├── basalt-calendar/   ← Calendar note format: marker frontmatter + fenced `ics` (ADR-051)
└── basalt-wasm/       ← Standalone WASM bridges (own workspaces)
    ├── frontmatter-wasm/  ← C-ABI keystroke-path frontmatter parser (ADR-015)
    └── graph-wasm/        ← C-ABI graph force-layout sim for GraphWorker (ADR-014)

apps/plugins/              ← WASM plugin ecosystem (see apps/plugins/README.md)
├── sdk/              ← Guest SDK — canonical WIT + generate_plugin! macro (ADR-046)
├── host/             ← wasmtime host — capability-gated runtime, discovery (root workspace member)
├── template/         ← Copy-me starter for new plugins
├── examples/         ← First-party showcase guests (clipper, views, metrics, pomodoro, leaf-lab)
└── harness/rogue/    ← T18 security-harness attack guests
```

> Each package and crate has its own `README.md` documenting its public API.
> Architectural decisions live in [`docs/adr/`](./docs/adr/).

## Quick Start

```bash
bun install
bun run dev          # build the host, start vite, open the Electron window
```

Requires Node/Bun plus a Rust toolchain for the native addon; Electron itself is
a dev dependency (`bun install` fetches its Chromium).
`bun run build:wasm` is needed only after Rust changes to the graph or
frontmatter WASM crates.

## Commands

```bash
bun run dev               # Electron dev harness (vite + main/preload build + window)
bun run lint              # Oxlint (root)
bun run lint:fix          # Oxlint autofix
bun run lint:typed        # Oxlint type-aware
bun run format            # Oxfmt (format all files)
bun run check:size        # Bundle-size check
cd apps/desktop && bun run typecheck  # TypeScript type-check (both tsconfigs)
cd apps/desktop && bun run test        # Vitest unit tests
cd apps/desktop && bun run build       # Production build (renderer + host bundles)
bun run build:debug:quick            # Fast native debug binary; no installer
bun run build:debug:quick:bench      # Same, with benchmark commands baked in (VITE_BENCH=1)
bun run build:app                    # Optimized addon + renderer + host, then package
bun run build:bench                  # Same with benchmark commands baked in (VITE_BENCH=1)
bun run build:wasm        # Regenerate graph_sim.wasm + frontmatter wasm
bun run verify:wasm       # Verify the graph-wasm C-ABI surface
```

`build:debug:quick` is for feature checks on the local machine. It uses Cargo's
debug profile for the addon and skips electron-builder packaging, and therefore
avoids the release profile's fat LTO, single-codegen-unit build. Append `:bench` to also bake in
the benchmark commands (`dev:watchdog`, `dev:editor-benchmark`, the ADR-045
surface suite) on a quick build. Debug Rust timings are not representative —
use `build:bench` for release-like performance numbers, and a bundled Linux
target only when packaging is needed.

`test`, `lint:rust`, `build:app`, and `build:debug:quick` run under
`scripts/with-limits.sh` — systemd CPU/RAM caps so concurrent dev sessions
can't swap-thrash the machine (`BASALT_LIMITS=0` disables; cargo is capped at
6 jobs via `.cargo/config.toml`).

## Documentation

- [`AGENTS.md`](./AGENTS.md) — agent rules, architecture, where-code-goes map
- [`CONVENTIONS.md`](./CONVENTIONS.md) — coding standards
- [`GLOSSARY.md`](./GLOSSARY.md) — canonical domain vocabulary
- [`docs/adr/`](./docs/adr/) — architecture decision records
- [`docs/conventions/`](./docs/conventions/) — detailed conventions by area
- [`docs/agents/`](./docs/agents/) — agent workflow configuration
