# Basalt — Agent Rules

> Mandatory for ALL AI agents (Claude, Codex, Gemini, etc.).  
> Violating any rule marked 🚫 is a hard error — stop and fix it.

---

## Context model — how to read these docs

This repo is large; the docs are layered so an agent loads only what it needs.
Treat the files below as **lazily loaded on trigger**, not as an always-on
dump. Keeping the always-loaded window lean is the single biggest lever for
correctness — a bloated context window degrades an agent's recall (the
"context rot" / lost-in-the-middle effects) and stale docs actively poison
decisions.

| File                                                               | Load when…                                                               | Always loaded?      |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------- |
| **`AGENTS.md`** (this file)                                        | Every session                                                            | ✅ yes — keep lean  |
| [`CONVENTIONS.md`](./CONVENTIONS.md)                               | **Every session — pre-flight** (mandatory before planning/editing code)  | ✅ yes — mandatory  |
| [`root README.md`](./README.md)                                    | Human orientation / quick start                                          | ⚠️ on demand        |
| [`apps/tauri/AGENTS.md`](apps/tauri/AGENTS.md)                     | Working inside `apps/tauri/` (app-layer rules)                           | ⚠️ auto via nesting |
| [`docs/CURRENT_WORK.md`](./docs/CURRENT_WORK.md)                   | Starting a session — the active workstream handoff                       | ✅ every session    |
| [`docs/RELEASE.md`](./docs/RELEASE.md)                             | Release / CI work — triggers, cost model, macOS-tag-only rule, checklist | ⚠️ on demand        |
| [`docs/adr/018-*.md`](docs/adr/011-registry-driven-workbench.md)   | Registry / shell / leaf / pane work (the architectural spine)            | ⚠️ on demand        |
| [`CONTEXT.md`](./CONTEXT.md)                                       | Domain vocabulary — naming anything new                                  | ⚠️ on demand        |
| [`docs/obsidian-ui-alignment.md`](./docs/obsidian-ui-alignment.md) | Matching Obsidian UI, extracting app.css, debugging editor CSS           | ⚠️ on demand        |
| [`docs/README.md`](./docs/README.md)                               | Finding any doc                                                          | ⚠️ on demand        |

Rules for keeping this lean:

- **This file is an index, not a reference.** Detail belongs in the lazy
  documents above, never duplicated here. If an explanation exists elsewhere,
  link to it (§8 ADR-as-provenance).
- **Never paste a whole ADR or a whole `README.md` into this file.**
- **Keep the status table fresh** (`docs/STATUS.md`). If it disagrees with
  `CURRENT_WORK.md`, CURRENT_WORK wins — and the status doc must be updated.
- **One concept, one word.** Vocabulary lives in CONVENTIONS §1.6; do not coin
  synonyms.

### Pre-flight — mandatory read order (every task, no exceptions)

Before planning OR editing any code, load in this order — skipping a file
caused real misfires (hand-rolled UI where shadcn primitives existed):

1. **`AGENTS.md`** (this file — architecture, status, commands)
2. **`CONVENTIONS.md`** (naming, styling, shadcn/ADR-002 UI policy §5.3, state)
3. **`docs/CURRENT_WORK.md`** (what's active right now)

Then run `bun run lint` as a **baseline precondition** — the result tells you
which of your edits will fail. Conventions are **machine-checked** by oxlint
plugins (`oxlint-plugins/basalt-architecture.mjs`); a `bun run lint` failure is
a hard stop, not a suggestion. Fix the violation, do not ship around it.

The rule-by-rule map (what each plugin rule catches, when it fires) is
CONVENTIONS §2.6 — read it before touching imports, feature boundaries, or
barrels.

---

## What We're Building

**Basalt** — an Obsidian-class desktop Markdown workspace. Tauri (Rust) backend, React frontend.

The bar is Obsidian, and then beat it: sub-16ms input latency, <800ms TTI, <150ms search on 5k notes. Every change is measured against that feel. When in doubt, prefer the approach that keeps the app fast.

Guiding principles (expanded in `CONVENTIONS.md` §0):

- **Truly cross-platform** — Linux, macOS, Windows. Platform seams isolated
  (e.g. `platform.rs`), never scattered.
- **Single-person project** — boring over clever; obvious over novel.
- **Clean, maintainable, modular** — one job per module, no dead code,
  no duplicate implementations.

## Current State

The feature-status table lives in
[`docs/STATUS.md`](./docs/STATUS.md) (moved 2026-09-14 so this file stays a
lean index). It mirrors what's done / what's next; `docs/CURRENT_WORK.md`
tracks the active workstream and wins on disagreement.

---

## 1. Architecture

Four layers. Dependencies flow downward only. No cycles.

```
┌─────────────────────────────────────────────────────┐
│  routes/          TanStack Router (exactly 1 route)   │
│  main.tsx         App entry, provider tree          │
└────────────────────────┬────────────────────────────┘
                         │ imports
┌────────────────────────▼────────────────────────────┐
│  app-shell/         Layout composition              │
│                     Wires features into UI          │
│                     ONLY place cross-feature        │
│                     wiring happens                  │
├─────────────────────────────────────────────────────┤
│  shared/            Cross-feature orchestration     │
│                     Vault ↔ Tabs ↔ Editor wiring    │
│                     Commands that need multiple     │
│                     features' stores                │
└────────────────────────┬────────────────────────────┘
                         │ imports
┌────────────────────────▼────────────────────────────┐
│  features/          Business logic per domain (15 folders)│
│  ├── vault/tabs/editor/search/settings/graph            │
│  ├── calendar/kanban/tasks/canvas/drawing               │
│  └── plugins/templates/export/assets                   │
│  🚫 NEVER import from another feature               │
│  ✅ MAY import types from another feature's types.ts│
└────────────────────────┬────────────────────────────┘
                         │ imports
┌────────────────────────▼────────────────────────────┐
│  packages/          ui/, editor/, commands/,        │
│                     keybindings/, theme/, views/,   │
│                     graph/, benchmarks/             │
│                     Primitives + registries.        │
│  🚫 No Tauri, no business state, no IPC (ui/)       │
└─────────────────────────────────────────────────────┘
```

| Layer          | Location                    | Responsibility                                         | Tauri?   |
| -------------- | --------------------------- | ------------------------------------------------------ | -------- |
| **Primitives** | `packages/ui/`              | Visual components. Props in, DOM out.                  | 🚫 Never |
| **Features**   | `apps/tauri/src/features/`  | State, hooks, business logic, IPC. One per domain.     | ✅ Yes   |
| **Shared**     | `apps/tauri/src/shared/`    | Cross-feature orchestration. Imports from 2+ features. | ✅ Yes   |
| **Shell**      | `apps/tauri/src/app-shell/` | Layout composition. Thin glue only.                    | ✅ Yes   |

**Litmus test:** Can this render in an empty `index.html` with zero backend?

- Yes → `packages/ui/`
- No, it's one domain → `apps/tauri/src/features/`
- No, it wires 2+ features → `apps/tauri/src/shared/`
- It's layout/chrome → `apps/tauri/src/app-shell/`

### Current directory structure

```
apps/tauri/src/
├── app-shell/              ← Layout composition (thin glue)
│   ├── Boot.tsx            ← One-time boot; settings + tab restore run in the
│   │                          route loader, before the first render (ADR-038)
│   ├── Ribbon.tsx            (far-left quick-access bar; Obsidian lexicon)
│   ├── SideDock.tsx          (generic registry-driven side dock)
│   ├── ThemeProvider.tsx
│   ├── Shell.tsx            ← Workspace grid + header band
│   ├── Overlays.tsx          (lazy modals / context menus)
│   ├── registrations.ts     ← viewRegistry()/leafRegistry entries (ADR-011)
│   └── views/               ← Registered dock views (FileExplorer, SearchView,│
│                              BookmarksView, Backlinks, Tags, CalendarView,  │
│                              AssetsView, NoteProperties)                   │
├── shared/                 ← Cross-feature orchestration
│   ├── useWorkspace.ts     (useWorkspace — app state for views)
│   ├── AppProvider.tsx     (useWorkspace + app context for views)
│   ├── LeafHeader.tsx      (per-leaf chrome band)   │
│   ├── PluginIframeLeaf.tsx (sandboxed iframe leaf, ADR-050)│
│   ├── clipboardService.ts (session clipboard, rich paste)│
│   └── commands/           (editorCommands, workspaceCommands, tableCommands,
│                            dockCommands, devBenchmarks)
├── features/               ← Business logic (zero cross-feature imports)
│  ├── editor/  search/  settings/  tabs/  vault/  graph/  tasks/  plugins/
│  └── canvas/  drawing/  calendar/  kanban/  templates/  export/  assets/
├── routes/                 ← TanStack Router (exactly 1 route: "/")
└── main.tsx

plugins/                   ← WASM plugin ecosystem (ADR-046/056/057/058), OUTSIDE crates/
├── sdk/                    (guest SDK crate — canonical WIT + generate_plugin!)
├── host/                   (wasmtime host crate — workspace member)
├── template/               (copy-me starter for new plugins)
├── examples/               (first-party guest plugins: clipper, views, metrics,
│                            pomodoro, leaf-lab — standalone builds)
└── harness/rogue/          (T18 security-harness attack guests)
```

---

## 2. Component Rules — [ADR-002](docs/adr/002-shadcn-radix-over-raw-html.md)

### 🚫 Always prefer shadcn/Radix over raw Tailwind markup

```tsx
// ❌ WRONG
<button className="px-4 py-2 bg-[var(--sat-accent-primary)] rounded">Save</button>
<div className="overflow-y-auto h-full">{children}</div>

// ✅ CORRECT
import { Button } from "@workspace/ui/components/ui/button";
<Button variant="default">Save</Button>
```

### 🚫 UI components MUST be dumb (stateless/presentational)

Components in `packages/ui/` MUST NOT: call `invoke()`, fetch data, manage business state, import from `apps/tauri/`, import from `@tauri-apps/*`.

They MAY contain: internal UI state (hover, open/close), refs for DOM measurement, event handlers that call prop callbacks.

---

## 3. Feature Rules

Full standards (naming, file budgets, state rules, anti-patterns) live in [`CONVENTIONS.md`](./CONVENTIONS.md). The hard lines:

- **Max 2 store files per feature** (`core.ts` + `persistence.ts`) — no mirror stores, no echo-chamber effects
- **Max 4 hooks per feature** — no wrapper hooks that just spread sub-hooks
- **🚫 No cross-feature or upward imports** — features never import each other; features NEVER import `shared/` or `app-shell/`; wiring goes through `shared/` (types-only exception via `types.ts`)
- **Every feature folder has `index.ts`** — the only legal import surface for other layers
- **Standard layout**: `lib/commands.ts` for commands; `lib/` for non-component context/helpers; named exports only (no `export default`)
- **Shared path utilities**: always use `{ basename, stemOf, isMarkdownPath, isCanvasPath, isDrawingPath, isKanbanPath, isCalendarPath, normalizePath }` from `@workspace/ui` (`src/lib/paths.ts`) rather than ad-hoc path parsing

---

## 4. Navigation Model — [ADR-003](docs/adr/003-state-driven-navigation.md)

Desktop workspace app — navigation is **state-driven**, not URL-driven.

The single route is `/` → Main workspace. 🚫 NEVER create a route for
something that should be a tab or panel (graph view, settings, backlinks,
canvas).

---

## 5. Styling — [ADR-001](docs/adr/001-sat-css-theme-tokens.md)

### 🚫 ALWAYS use `--sat-*` theme variables for ALL colors

```tsx
// ❌ WRONG
<div className="bg-blue-600 text-white border-gray-700">
<div className="bg-[#1e293b]">

// ✅ CORRECT
<div className="bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] border-[var(--sat-layout-border)]">
```

Token families: `--sat-surface-*`, `--sat-text-*`, `--sat-accent-*`, `--sat-layout-*`, `--sat-state-*`, `--sat-editor-*`

Tailwind is allowed for layout/spacing only (`flex`, `gap-2`, `p-4`, `grid`, `w-full`).

---

## 6. Performance — [ADR-005](docs/adr/005-typescript-rust-responsibilities.md)

- Heavy compute (parsing, search, indexing) → **Rust** (`crates/`)
- Long lists → always virtualize (`@tanstack/react-virtual`)
- Batch `invoke()` calls — never N serial calls when 1 batched call works
- Lazy-load non-critical panels with `React.lazy()` + `Suspense`
- **Benchmark and compare at SUPER-LARGE vault scale (≥25k notes).** Our
  target userbase is power users with huge vaults (the people Obsidian's
  forums describe lagging). Every performance claim, benchmark fixture, and
  Obsidian comparison MUST be made at that scale — small-vault numbers are
  marketing, not evidence. Criterion tiers: include a 25k fixture wherever
  a 5k one exists.
- **Bottleneck hunting:** if the editor feels slow (typing lag, freezes,
  stray rebuilds), use the editor debug flow — the command-palette entries
  `dev:watchdog` / `dev:watchdog-report`, `dev:editor-benchmark`, and
  `dev:editor-benchmark-isolation` (registered in
  `shared/commands/devBenchmarks.ts`; palette commands, not npm scripts),
  plus the `editorBenchmarkState.debug` phase timings. The full recipe (and
  how it caught the task-management regressions) is in
  [`docs/performance-baseline.md`](docs/performance-baseline.md#debug-flow--finding-a-bottleneck-save-this-recipe).

---

## 7. Commands

```bash
bun run dev          # Start Tauri dev server (repo root)
bun run lint         # Oxlint (repo root)
bun run test         # Vitest, all projects (repo root)
bun run lint:rust    # cargo clippy -D warnings && cargo test --workspace
cd apps/tauri && bunx tsc --noEmit   # TypeScript type-check
bun run build:app    # Production build (release Rust, no bundle)
bun run build:bench  # Bench-enabled production build (VITE_BENCH=1)
bun run build:debug:quick  # Fast debug build
bun run build:debug:quick:bench  # Fast debug build + benchmark commands (VITE_BENCH=1)
bun run build:wasm   # Regenerate graph_sim.wasm + frontmatter WASM
```

Always run `bun run lint && bunx tsc --noEmit` after completing any implementation step.

Heavy commands (`test`, `lint:rust`, `build:app`, `build:debug:quick`) run under
`scripts/with-limits.sh` — systemd CPU/RAM caps so parallel agents can't
swap-thrash the laptop. `BASALT_LIMITS=0` disables; cargo itself is capped at
6 jobs via `.cargo/config.toml` (override with `cargo -j<N>`).

---

## 8. Architectural Decision Records

When we finalize an architectural decision, document it in `docs/adr/NNN-name.md`:

<!-- ADR_INDEX_START -->

| File                                                                                                             | Decision                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [001-sat-css-theme-tokens](docs/adr/001-sat-css-theme-tokens.md)                                                 | ADR-001: `--sat-*` CSS Custom Properties for All Colors                                                    |
| [002-shadcn-radix-over-raw-html](docs/adr/002-shadcn-radix-over-raw-html.md)                                     | ADR-002: shadcn/Radix Over Raw Tailwind Markup                                                             |
| [003-state-driven-navigation](docs/adr/003-state-driven-navigation.md)                                           | ADR-003: State-Driven Navigation Within the Workspace                                                      |
| [004-zustand-feature-state](docs/adr/004-zustand-feature-state.md)                                               | ADR-004: Zustand for Feature State Management                                                              |
| [005-typescript-rust-responsibilities](docs/adr/005-typescript-rust-responsibilities.md)                         | ADR-005: TypeScript vs Rust Responsibility Split                                                           |
| [006-native-search-architecture](docs/adr/006-native-search-architecture.md)                                     | ADR-006: Native Search Architecture — Tantivy + Nucleo                                                     |
| [007-rust-crate-restructure](docs/adr/007-rust-crate-restructure.md)                                             | ADR-007: Rust Crate Restructure — Hyphenated Names, Single Responsibility                                  |
| [008-obsidian-style-note-creation](docs/adr/008-obsidian-style-note-creation.md)                                 | ADR-008: Obsidian-Style Instant Note Creation                                                              |
| [009-prose-typography-system](docs/adr/009-prose-typography-system.md)                                           | ADR-009: Prose Typography System — Inter, Heading Scale, Editor Font Wiring                                |
| [010-benchmark-infrastructure](docs/adr/010-benchmark-infrastructure.md)                                         | ADR-010: Benchmark Infrastructure — Criterion for Performance Measurement                                  |
| [011-registry-driven-workbench](docs/adr/011-registry-driven-workbench.md)                                       | ADR-011: Registry-Driven Workbench                                                                         |
| [012-editor-decoration-pipeline](docs/adr/012-editor-decoration-pipeline.md)                                     | ADR-012: Editor Decoration Pipeline — Single-Pass Architecture                                             |
| [013-desktop-tier-performance](docs/adr/013-desktop-tier-performance.md)                                         | ADR-013: Desktop-Tier Performance Architecture                                                             |
| [014-graph-view-architecture](docs/adr/014-graph-view-architecture.md)                                           | ADR-014: Graph View Architecture                                                                           |
| [015-frontmatter-engine](docs/adr/015-frontmatter-engine.md)                                                     | ADR-015: Frontmatter Engine — Structured, Typed, First-Class Properties                                    |
| [016-inline-title-rename](docs/adr/016-inline-title-rename.md)                                                   | ADR-016: Inline Note Title + Rename — Scroller-Injected React Title                                        |
| [017-editor-surface-typography](docs/adr/017-editor-surface-typography.md)                                       | ADR-017: Editor Surface Typography and Spatial Rhythm                                                      |
| [018-tab-lifecycle-and-persistence](docs/adr/018-tab-lifecycle-and-persistence.md)                               | ADR-018: Tab Lifecycle and Workspace Persistence                                                           |
| [019-html-rendering-in-markdown](docs/adr/019-html-rendering-in-markdown.md)                                     | ADR-019: HTML Rendering in Markdown — Sanitization and Rendering Pipeline                                  |
| [020-dql-query-engine](docs/adr/020-dql-query-engine.md)                                                         | ADR-020: DQL Query Engine — basalt-tables Crate                                                            |
| [021-dql-aggregation](docs/adr/021-dql-aggregation.md)                                                           | ADR-021: DQL Aggregation — GROUP BY, FLATTEN, Aggregate Functions                                          |
| [022-single-renderer-architecture](docs/adr/022-single-renderer-architecture.md)                                 | ADR-022: Single Renderer — Unify Edit and Reading Modes                                                    |
| [023-rust-crates-quality-refactor](docs/adr/023-rust-crates-quality-refactor.md)                                 | ADR-023: Rust Crates Quality Refactor — Practices, Structure, Plan                                         |
| [024-pdf-export-snapshot-reading-mode](docs/adr/024-pdf-export-snapshot-reading-mode.md)                         | ADR-024: PDF Export — Snapshot of Reading Mode                                                             |
| [025-split-pane-layout-tree](docs/adr/025-split-pane-layout-tree.md)                                             | ADR-025: Split Pane Layout Tree — VS Code Grid + Obsidian Flexibility                                      |
| [026-syntax-registry](docs/adr/026-syntax-registry.md)                                                           | ADR-026: Syntax Registry — Single-Parser Grammar Manifests                                                 |
| [027-embed-rendering](docs/adr/027-embed-rendering.md)                                                           | ADR-027: Embed Rendering — Real Media in Every Surface                                                     |
| [028-infinite-canvas](docs/adr/028-infinite-canvas.md)                                                           | ADR-028: Infinite Canvas — Spatial Note Layout                                                             |
| [029-core-plugin-architecture](docs/adr/029-core-plugin-architecture.md)                                         | ADR-029: Core Plugin Architecture — Self-Contained First-Party Plugins                                     |
| [030-settings-system-architecture](docs/adr/030-settings-system-architecture.md)                                 | ADR-030: Settings System Architecture — Registry-Driven Settings Modal                                     |
| [031-file-decomposition-structural-clarity](docs/adr/031-file-decomposition-structural-clarity.md)               | ADR-031: File Decomposition for Structural Clarity                                                         |
| [032-mermaid-math-rendering](docs/adr/032-mermaid-math-rendering.md)                                             | ADR-032: Mermaid Diagrams + KaTeX Math Rendering                                                           |
| [033-editor-typing-latency-optimization](docs/adr/033-editor-typing-latency-optimization.md)                     | ADR-033: Editor Typing Latency & Live-Preview Pipeline Optimization                                        |
| [034-zero-ast-parser-simd-optimization](docs/adr/034-zero-ast-parser-simd-optimization.md)                       | ADR-034: Markdown & Frontmatter Zero-AST Scanner + SIMD Optimization                                       |
| [035-full-text-and-fuzzy-search-architecture](docs/adr/035-full-text-and-fuzzy-search-architecture.md)           | ADR-035: Full-Text & Fuzzy Search Engine Architecture                                                      |
| [036-graph-view-layout-and-wasm-simulation](docs/adr/036-graph-view-layout-and-wasm-simulation.md)               | ADR-036: Graph View Layout & WASM Force Simulation                                                         |
| [037-dql-query-engine-execution-and-optimization](docs/adr/037-dql-query-engine-execution-and-optimization.md)   | ADR-037: DQL Query Engine Execution & Optimization                                                         |
| [038-instant-two-tier-boot-and-decoupled-indexing](docs/adr/038-instant-two-tier-boot-and-decoupled-indexing.md) | ADR-038: Instant Two-Tier Boot & Decoupled Indexing Architecture                                           |
| [039-native-drawing-infinite-canvas](docs/adr/039-native-drawing-infinite-canvas.md)                             | ADR-039: Native Drawing and Infinite Whiteboard Integration                                                |
| [040-native-task-management-system](docs/adr/040-native-task-management-system.md)                               | ADR-040: Native Task Management System                                                                     |
| [041-clipboard-service-architecture](docs/adr/041-clipboard-service-architecture.md)                             | ADR-041: Clipboard Service Architecture — VS Code Model                                                    |
| [042-native-kanban-board](docs/adr/042-native-kanban-board.md)                                                   | ADR-042: Native Kanban Board — Obsidian kanban-plugin Format Compatibility with a Rust Core                |
| [043-obsidian-style-side-dock](docs/adr/043-obsidian-style-side-dock.md)                                         | ADR-043: Obsidian-Style Side Docks — Dock Groups, Icon Strips, and View Affordances                        |
| [044-leaf-kind-resolution](docs/adr/044-leaf-kind-resolution.md)                                                 | ADR-044: Leaf-Kind Resolution — One Rust Authority, Indexed Materialization                                |
| [045-benchmark-framework](docs/adr/045-benchmark-framework.md)                                                   | ADR-045: Unified Frontend Benchmark Architecture — Declarative Specs on a Restoration Kernel               |
| [046-wasm-plugin-host](docs/adr/046-wasm-plugin-host.md)                                                         | ADR-046: WASM Plugin Host — Wasmtime Component Model, WIT Contract, Registry Integration                   |
| [047-paste-cleaning-format-paste](docs/adr/047-paste-cleaning-format-paste.md)                                   | ADR-047: Paste Cleaning & Format Paste — Terminal-to-Markdown on Insert                                    |
| [048-plugin-workbench-integration-and-runtime](docs/adr/048-plugin-workbench-integration-and-runtime.md)         | ADR-048: Plugin Workbench Integration — Structural Registries vs UI State, CM6 Reconstructor, Event Broker |
| [049-dynamic-plugin-leaf-types](docs/adr/049-dynamic-plugin-leaf-types.md)                                       | ADR-049: Dynamic Plugin Leaf Types — Extensible LeafKind, register-leaf WIT, PluginLeafHost Container      |
| [050-sandboxed-iframe-leaf-ui](docs/adr/050-sandboxed-iframe-leaf-ui.md)                                         | ADR-050: Sandboxed Iframe Leaf UI — Third-Party Renderers for Custom Leaves                                |
| [051-core-calendar-markdown-notes](docs/adr/051-core-calendar-markdown-notes.md)                                 | ADR-051: Core Calendar — Marker Markdown Notes, Not the `.ics` Plugin                                      |
| [052-vault-indexing-and-acid-cache](docs/adr/052-vault-indexing-and-acid-cache.md)                       | ADR-052: Vault Indexing & ACID Cache — `VaultDb` with `redb`, Atomic Single-Row Saves, Sub-0.05ms Queries |
|[053-tauri3-alpha-cef-migration](docs/adr/053-tauri3-alpha-cef-migration.md)                     | ADR-053: WebKitGTK to Tauri 3-alpha + CEF Migration - why CEF, why not Electron/WebKitGTK |
|[054-boot-stage-readiness](docs/adr/054-boot-stage-readiness.md) | ADR-054: Boot-Stage Readiness — one generation-stamped state replaces the five boot readiness devices (implementation pending) |

<!-- ADR_INDEX_END -->

## Quick Reference: Where Does It Go?

| I need to...                          | Put it in...                                                                |
| ------------------------------------- | --------------------------------------------------------------------------- |
| Create a visual component             | `packages/ui/src/components/`                                               |
| Add a shadcn primitive                | `packages/ui/src/components/ui/`                                            |
| Add tab/pane business logic           | `apps/tauri/src/features/tabs/`                                             |
| Add editor business logic             | `apps/tauri/src/features/editor/`                                           |
| Add graph view/leaf UI + engine       | `apps/tauri/src/features/graph/`                                            |
| Add vault/file-tree business logic    | `apps/tauri/src/features/vault/`                                            |
| Add calendar leaf (ADR-051)           | `apps/tauri/src/features/calendar/`                                         |
| Add kanban board (ADR-042)            | `apps/tauri/src/features/kanban/`                                           |
| Add task widgets (ADR-040)            | `apps/tauri/src/features/tasks/`                                            |
| Add drawing leaf (ADR-039)            | `apps/tauri/src/features/drawing/`                                          |
| Add templates/dailies (ADR-029)       | `apps/tauri/src/features/templates/`                                        |
| Add PDF export (ADR-024)              | `apps/tauri/src/features/export/`                                           |
| Add asset health audit                | `apps/tauri/src/features/assets/`                                           |
| Add calendar compute (Rust)           | `crates/basalt-calendar/`                                                   |
| Wire views + tabs + editor together   | `apps/tauri/src/shared/`                                                    |
| Register a global keyboard shortcut   | `packages/keybindings/` (keybindings.json)                                  |
| Add a Tauri command handler           | `apps/tauri/src-tauri/src/lib.rs`                                           |
| Add markdown parsing logic            | `crates/basalt-parser/`                                                     |
| Add vault/filesystem operations       | `crates/basalt-vault/`                                                      |
| Add shared Rust domain types          | `crates/basalt-types/`                                                      |
| Add graph/backlinks compute           | `crates/basalt-graph/`                                                      |
| Add canvas business logic / rendering | `apps/tauri/src/features/canvas/`                                           |
| Add canvas compute (Rust)             | `crates/basalt-canvas/`                                                     |
| Add search/indexing compute           | `crates/basalt-search/`                                                     |
| Add plugin UI / settings / state      | `apps/tauri/src/features/plugins/`                                          |
| Add plugin host runtime / lifecycle   | `plugins/host/`                                                             |
| Add plugin port adapters (Tauri app)  | `apps/tauri/src-tauri/src/core/plugins/`                                    |
| Add plugin leaf UI (third-party pane) | `<plugin>/ui/` (self-contained bundle, ADR-050 — never `shared/`/`App.css`) |

---

## Git Commit Rules

- 🚫 **NEVER** add a `Co-Authored-By` trailer (or any auto-generated trailer such as `Co-Authored-By: ...`) to commit messages. This is a hard, user-mandated rule — commit messages must carry **no trailers**. When asked to commit, write the message body yourself and omit trailers entirely.

### Default workflow — the review loop

Every finished change follows this order, in sequence:

1. **Commit** the change (message per the rules above)
2. **Code review** — run the `code-review` skill on the commit
3. **Ponytail audit** — run the `ponytail-audit` skill
4. **Ponytail review** — run the `ponytail-review` skill

Follow-up fixes to a change still in review keep their own commits, and the
review ground truth is always the latest commit in the sequence. Trivial
fix commits (doc-only typo/path corrections) skip the review loop and commit
directly.

---

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues in `github.com/PranavKumar9529desai/Basalt`, driven via the `gh` CLI (PRs are not a triage surface). See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical roles with default label strings: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: the root `CONTEXT.md` is the full domain glossary (there is no `CONTEXT-MAP.md`); `docs/adr/` holds system-wide decisions. See `docs/agents/domain.md`.
