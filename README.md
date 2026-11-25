<div align="center">

<img src="./assets/branding/basalt-banner.png" alt="Basalt" width="100%" />

# Basalt

**Local-first, high-performance Markdown workspace and personal knowledge management (PKM) desktop app.**

Built with a **Rust core** loaded in-process via Node-API (`napi-rs`), a **React + CodeMirror 6** frontend, a **WebGL2** knowledge graph, and **sandboxed WebAssembly plugins**.

[![Version](https://img.shields.io/badge/version-0.9.0-1f2937?style=flat-square)](./apps/desktop/package.json)
[![License](https://img.shields.io/badge/license-MIT-1f2937?style=flat-square)](./apps/desktop/package.json)
[![Rust](https://img.shields.io/badge/core-Rust%20%2B%20napi--rs-b7410e?style=flat-square)](./crates/README.md)
[![Electron](https://img.shields.io/badge/shell-Electron%20%2B%20React-2563eb?style=flat-square)](./apps/desktop/package.json)
[![WASM Plugins](https://img.shields.io/badge/plugins-wasm32--wasip2-654ff0?style=flat-square)](./apps/plugins/README.md)

</div>

---

## Why Basalt?

Most Markdown workspaces slow down as a vault grows. Basalt moves parsing, indexing, search, graph layout, and query execution out of JavaScript and into a multi-crate **Rust engine** (`basalt-napi`) running directly inside the Electron host:

- **Your files stay yours** — plain Markdown, YAML frontmatter, JSON Canvas, Excalidraw, and `.ics` files in a local folder with no proprietary lock-in.
- **Built for large vaults** — parallel disk indexing, incremental reindexing, and a persistent ACID `redb` per-note cache (`basalt-vault`) keep note switching instant.
- **Strict architectural boundaries** — unidirectional dependencies across TypeScript packages, Rust domain crates, and capability-gated WASM plugins.

---

## Core Capabilities

| Area | What's Included |
| --- | --- |
| **Editor & Live Preview** | CodeMirror 6 editing surface (`@workspace/editor`) with live preview, reading mode, block widgets, and a C-ABI WASM frontmatter parser (`frontmatter-wasm`) on the keystroke path. |
| **Search & Navigation** | Tantivy BM25 full-text search and Nucleo fuzzy filename matching (`basalt-search`), plus backlinks, outgoing links, tags, and bookmarks. |
| **Knowledge Graph** | Hardware-accelerated WebGL2 graph renderer (`@workspace/graph`) driven by a Barnes-Hut force-directed layout engine (`basalt-graph` + `graph-wasm`). |
| **Queries & Bases** | DQL query engine (`FROM`, `WHERE`, `SORT`, `GROUP BY`, `FLATTEN`, aggregates) via `basalt-tables` and `.base` table views via `basalt-bases`. |
| **Visual & Planning Surfaces** | JSON Canvas 1.0 (`basalt-canvas`), Excalidraw drawings (`basalt-drawing`), Obsidian-compatible Kanban boards (`basalt-kanban`), Calendar notes (`basalt-calendar`), and Task management (`basalt-task`). |
| **Sandboxed WASM Plugins** | Component-model (`wasm32-wasip2`) plugins hosted in `wasmtime` (`apps/plugins/`) with capability-gated manifests (`vault:read`, `vault:write`, `storage:kv`, `net:http`, `ui:register`), memory limits, and epoch interruption. |
| **Themes & Shortcuts** | Tokenized `--sat-*` theming system (`@workspace/theme`), global command palette (`@workspace/commands`), and context-aware keybindings (`@workspace/keybindings`). |

---

## Quick Start

### Prerequisites

- [Bun](https://bun.sh/) and Node.js
- [Rust toolchain](https://rustup.rs/) (for building the native `basalt-napi` addon)

### Run in Development

```bash
bun install
bun run dev          # builds host bundles, starts Vite, and opens the Electron window
```

> Electron is installed as a dev dependency (`bun install` fetches its Chromium binary).  
> `bun run build:wasm` is only needed after editing the Rust WASM bridges in `crates/basalt-wasm/`.

---

## Architecture

Basalt enforces strict downward dependency flow across its frontend layers, Rust core, and plugin host.

```text
packages/                  ← Pure TypeScript primitives (no IPC, no host runtime, no business state)
├── ui/                    ← Design system primitives & shadcn components
├── editor/                ← CodeMirror 6 markdown editor extensions & theme
├── views/                 ← View & leaf registries + LeafServices seam
├── commands/              ← Global command registry
├── keybindings/           ← Hotkey resolution & when-clause evaluation
├── theme/                 ← --sat-* CSS token pipeline & theme manifest
├── graph/                 ← WebGL2 graph renderer
├── platform/              ← Typed IPC & native bridge contracts
├── utils/                 ← Shared path, link-key, and formatting helpers
└── benchmarks/            ← Frontend benchmark kernel & SurfaceSpec suite

apps/desktop/src/renderer/ ← Electron renderer (dependencies flow down: features → shared → app-shell → routes)
├── features/              ← Domain modules (vault, editor, search, graph, bases, canvas, drawing, kanban, tasks, calendar, …)
├── shared/                ← Cross-feature orchestration
├── app-shell/             ← Thin layout & chrome composition
└── routes/                ← Single-route TanStack Router shell ("/")

crates/                    ← Rust core (see crates/README.md)
├── basalt-napi/           ← Node-API bridge exposing Rust compute to Electron
├── basalt-vault/          ← Parallel indexing, file watcher, and persistent redb cache
├── basalt-parser/         ← Zero-AST byte scanner, typed YAML frontmatter, DQL grammar
├── basalt-search/         ← Tantivy BM25 full-text + Nucleo fuzzy search
├── basalt-graph/          ← Wiki-link/tag graph + Barnes-Hut force layout
├── basalt-tables/         ← DQL query & task query execution
├── basalt-bases/          ← .base YAML config & vault table engine
├── basalt-task/           ← Task line grammar, priorities, and urgency scoring
├── basalt-canvas/         ← JSON Canvas 1.0 parser/serializer
├── basalt-drawing/        ← Excalidraw (.excalidraw / .excalidraw.md) support
├── basalt-kanban/         ← Obsidian kanban-plugin round-trip format
├── basalt-calendar/       ← Calendar marker notes & fenced .ics support
├── basalt-types/          ← Shared domain types & canonical path/link utilities
└── basalt-wasm/           ← Standalone WASM bridges (frontmatter-wasm, graph-wasm)

apps/plugins/              ← WASM Component Model plugin ecosystem (see apps/plugins/README.md)
├── sdk/                   ← Guest SDK & canonical WIT contract (basalt:plugin)
├── host/                  ← wasmtime host runtime & capability enforcement
├── template/              ← Starter template for new plugins
└── examples/              ← First-party guests (clipper, views, metrics, pomodoro, leaf-lab)
```

---

## Commands

### Development & Verification

```bash
bun run dev                  # Start Electron dev harness (Vite + host + window)
bun run lint                 # Oxlint + architecture, file-budget, token, and doc gates
bun run lint:typed           # Type-aware Oxlint pass
bun run format               # Format files with Oxfmt
bun run test                 # Run Vitest suite
bun run lint:rust            # cargo clippy (-D warnings) + cargo test across workspace
cd apps/desktop && bun run typecheck
```

### Building & Packaging

```bash
bun run build:debug:quick        # Fast local debug build (native addon + renderer + host, no installer)
bun run build:debug:quick:bench  # Same as above with benchmark commands enabled (VITE_BENCH=1)
bun run build:app                # Optimized release addon + bundles + Linux package
bun run build:bench              # Release build with benchmark commands enabled (VITE_BENCH=1)
bun run build:wasm               # Rebuild frontmatter-wasm & graph-wasm bridges
bun run verify:wasm              # Verify the graph-wasm C-ABI surface
```

> Heavy commands (`test`, `lint:rust`, `build:app`, `build:debug:quick`) run under [`scripts/with-limits.sh`](./scripts/with-limits.sh) to cap CPU/RAM usage during concurrent dev sessions (`BASALT_LIMITS=0` disables limits; Cargo jobs are capped in `.cargo/config.toml`).

### Agent & Inspection Tooling

Basalt ships a built-in agent tool layer for inspecting live app state, editor structure, and performance profiles without writing ad-hoc CDP scripts:

```bash
bun run agent:dev            # Launch an isolated dev instance
bun run agent:doctor         # Verify the agent tool layer is reachable
bun run agent:list           # List available inspection tools
```

---

## Documentation

| Document | Purpose |
| --- | --- |
| [`AGENTS.md`](./AGENTS.md) | Agent rules, layer contracts, and quick-reference commands |
| [`CONVENTIONS.md`](./CONVENTIONS.md) | Frontend & workspace coding standards |
| [`GLOSSARY.md`](./GLOSSARY.md) | Canonical domain vocabulary |
| [`crates/README.md`](./crates/README.md) | Rust crate dependency map and module conventions |
| [`packages/README.md`](./packages/README.md) | Shared TypeScript package map |
| [`apps/plugins/README.md`](./apps/plugins/README.md) | WASM plugin SDK, host capabilities, and authoring guide |
| [`docs/adr/`](./docs/adr/) | Architecture Decision Records (ADRs) |
| [`docs/conventions/`](./docs/conventions/) | Detailed area-specific conventions |

---

## License

Licensed under the [MIT License](./apps/desktop/package.json).
