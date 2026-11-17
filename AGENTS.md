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

| File                                           | Load when…                                                              | Always loaded?      |
| ---------------------------------------------- | ----------------------------------------------------------------------- | ------------------- |
| **`AGENTS.md`** (this file)                    | Every session                                                           | ✅ yes — keep lean  |
| [`CONVENTIONS.md`](./CONVENTIONS.md)           | **Every session — pre-flight** (mandatory before planning/editing code) | ✅ yes — mandatory  |
| [`root README.md`](./README.md)                | Human orientation / quick start                                         | ⚠️ on demand        |
| [`apps/desktop/AGENTS.md`](apps/desktop/AGENTS.md) | Working inside `apps/desktop/` (app-layer rules)                          | ⚠️ auto via nesting |
| [`CONTEXT.md`](./CONTEXT.md)                   | Domain vocabulary — naming anything new                                 | ⚠️ on demand        |
| [`docs/conventions/`](./docs/conventions/)     | Detailed Rust, frontend utils, file-org, or testing standards           | ⚠️ on demand        |

Rules for keeping this lean:

- **This file is an index, not a reference.** Detail belongs in the lazy
  documents above, never duplicated here. If an explanation exists elsewhere,
  link to it (§8 ADR-as-provenance).
- **Never paste a whole ADR or a whole `README.md` into this file.**
- **One concept, one word.** Vocabulary lives in CONVENTIONS §1.6; do not coin
  synonyms.

### Pre-flight — mandatory read order (every task, no exceptions)

Before planning OR editing any code, load in this order — skipping a file
caused real misfires (hand-rolled UI where shadcn primitives existed):

1. **`AGENTS.md`** (this file — architecture, commands)
2. **`CONVENTIONS.md`** (naming, styling, shadcn UI policy §5.3, state, layer rules)

Then run `bun run lint` as a **baseline precondition** — the result tells you
which of your edits will fail. Conventions are **machine-checked** by oxlint
plugins (`oxlint-plugins/basalt-architecture.mjs`); a `bun run lint` failure is
a hard stop, not a suggestion. Fix the violation, do not ship around it.

The rule-by-rule map (what each plugin rule catches, when it fires) is
CONVENTIONS §2.6 — read it before touching imports, feature boundaries, or
barrels.

---

## Interaction & Execution Boundary Rules

- 🚫 **Question vs. Action Boundary:** When the user asks a question, uses a question mark (`?`), asks for an opinion, or requests an explanation (e.g., *"why?"*, *"what do you think?"*, *"what does this mean?"*, *"explain only"*), the agent MUST STOP and ONLY answer/explain in text. 
- 🚫 **NEVER mutate code, edit files, or execute write operations in response to a question.** Wait for the user to explicitly say *"implement this"*, *"fix this"*, *"go ahead and code"*, or an unambiguous action command before modifying any files.
- 🚫 **NEVER introduce ad-hoc hardcodes or plugin special-cases:** Never hardcode third-party plugin markers or specific file signatures (e.g., `"tldraw-file"`, vendor schemas) in core search, parsing, or indexing crates to paper over scoring discrepancies. Fix the underlying ranking weights, parser contracts, or classification rules at the root.
- 🚫 **Canonical Reuse Invariant (Anti-Shadow Rule):** NEVER write parallel, substitute, or shadow implementations of any command, parser, or domain logic that already exists in the repository. If functionality exists anywhere in `crates/` or existing backend modules, the agent MUST bridge to or reuse the canonical implementation. Creating a duplicate second source of truth is a hard error that halts execution immediately.
- 🚫 **No Legacy Code:** Basalt is a single-user project in active development — there is no backward-compatibility surface to preserve. When a feature, module, widget, or UI is replaced, DELETE the old implementation in the same change: files, exports, CSS, tests, aliases, adapters, and dead re-exports. Never keep two implementations behind a flag, a "legacy" path, or a compatibility shim, and never name anything "legacy". The only compatibility code allowed is persisted-data migration, and it lives in one explicit migration module.
- 🚫 **Behavioral Probe Contract (No Unverified Completion):** NEVER declare a bug "fixed" or a feature "working" based on compilation alone. The agent MUST execute a behavioral probe that directly asserts on runtime output, on-disk file bytes, or API payloads. If a probe fails, the agent MUST STOP, state the empirical failure, and re-evaluate—never apply speculative band-aids to shadow code.
- 🚫 **Zero Silent Shortcuts (Seam Disclosure):** When an architectural boundary (e.g. macro coupling, C-ABI) prevents direct code reuse, the agent MUST STOP and state the exact obstruction to the user before writing any code. Never take a silent shortcut that replaces a hardened subsystem with toy logic.

---
## What We're Building

**Basalt** — an Obsidian-class desktop Markdown workspace. Electron host + Rust core
(`napi-rs`) backend, React frontend.

The bar is Obsidian, and then beat it: sub-16ms input latency, <800ms TTI, <150ms search on 5k notes. Every change is measured against that feel. When in doubt, prefer the approach that keeps the app fast.

Guiding principles (expanded in `CONVENTIONS.md` §0):

- **Truly cross-platform** — Linux, macOS, Windows. Platform seams isolated
  (e.g. `platform.rs`), never scattered.
- **Single-person project** — boring over clever; obvious over novel.
- **Clean, maintainable, modular** — one job per module, no dead code,
  no duplicate implementations.

## Current State

The core Obsidian-class desktop architecture is established and active:
- **Desktop runtime**: Electron (main + preload + renderer) with the Rust engine
  loaded in-process as a Node-API addon (`crates/basalt-napi` → `libbasalt.node`),
  across Linux, macOS, and Windows (ADR-091).
- **4-layer architecture**: Uncontrolled CM6 editor, split layout tree, and registry-driven workbench (`viewRegistry` + `leafRegistry`).
- **Native search**: Tantivy BM25 full-text + Nucleo fuzzy search in Rust (`crates/basalt-search`).
- **Knowledge views**: WebGL2/WASM Graph, Infinite Canvas, Native Drawing, Kanban, and Calendar.
- **Verified test suite**: 152 test files (1,300+ tests) passing across backend crates and frontend packages.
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
│  🚫 No host runtime, no business state, no IPC (ui/) │
└─────────────────────────────────────────────────────┘
```

| Layer          | Location                    | Responsibility                                         | Host I/O? |
| -------------- | --------------------------- | ------------------------------------------------------ | --------- |
| **Primitives** | `packages/ui/`              | Visual components. Props in, DOM out.                  | 🚫 Never |
| **Features**   | `apps/desktop/src/renderer/features/`  | State, hooks, business logic, IPC. One per domain.     | ✅ Yes   |
| **Shared**     | `apps/desktop/src/renderer/shared/`    | Cross-feature orchestration. Imports from 2+ features. | ✅ Yes   |
| **Shell**      | `apps/desktop/src/renderer/app-shell/` | Layout composition. Thin glue only.                    | ✅ Yes   |

**Litmus test:** Can this render in an empty `index.html` with zero backend?

- Yes → `packages/ui/`
- No, it's one domain → `apps/desktop/src/renderer/features/`
- No, it wires 2+ features → `apps/desktop/src/renderer/shared/`
- It's layout/chrome → `apps/desktop/src/renderer/app-shell/`

### Current directory structure

```
apps/desktop/
├── src/main/               ← Electron host: window, asset protocol, RPC dispatch
├── src/preload/            ← contextBridge → `window.basalt` (the only host surface)
├── electron-builder.yml    ← packaging: dist/** + native addon as extraResource
└── src/renderer/           ← React app (everything below)
    ├── app-shell/          ← Layout composition (thin glue)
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

## 2. Component Rules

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

Components in `packages/ui/` MUST NOT: call `window.basalt.invoke()`, fetch data, manage business state, import from `apps/desktop/`, import from `electron`.

They MAY contain: internal UI state (hover, open/close), refs for DOM measurement, event handlers that call prop callbacks.

---

## 3. Feature Rules

Full standards (naming, file budgets, state rules, anti-patterns) live in [`CONVENTIONS.md`](./CONVENTIONS.md). The hard lines:

- **Max 2 store files per feature** (`core.ts` + `persistence.ts`) — no mirror stores, no echo-chamber effects
- **Max 4 hooks per feature** — no wrapper hooks that just spread sub-hooks
- **🚫 No cross-feature or upward imports** — features never import each other; features NEVER import `shared/` or `app-shell/`; wiring goes through `shared/` (types-only exception via `types.ts`)
- **Every feature folder has `index.ts`** — the only legal import surface for other layers
- **Standard layout**: `lib/commands.ts` for commands; `lib/` for non-component context/helpers; named exports only (no `export default`)
- **Shared path utilities**: always use `{ basename, dirname, stemOf, isMarkdownPath, isCanvasPath, isDrawingPath, isKanbanPath, isCalendarPath, normalizePath }` from `@workspace/ui` / `@workspace/utils` (`packages/utils/src/paths.ts`) rather than ad-hoc path parsing (machine-enforced by `basalt/no-adhoc-path-parsing`)
- **Link identity**: which spellings name a file (`[[Note]]`, `[[Note.md]]`, `[[sketch.excalidraw]]` → `sketch.excalidraw.md`) is defined ONCE, in `basalt_types::link_key`. Rust resolvers use `link_keys`/`normalize_link_target`; the renderer gets the same keys with the tree (BTRE v4 `node.linkKeys`) and only does `VaultTreeIndex.findLinkTarget` lookups. 🚫 Never append or strip `.md`/`.excalidraw` in TypeScript to resolve a link (machine-enforced by `basalt/no-adhoc-link-resolution`)
- **Shared formatting utilities**: use `{ formatSize, formatRelativeTimestamp }` from `@workspace/ui` / `@workspace/utils` (`packages/utils/src/format.ts`) rather than hand-rolling timestamp / relative time formats or calling impure `new Date()` directly during render
- **Lifecycle subscriptions & disposables**: use `DisposableStore` from `@workspace/utils` (`src/disposable.ts`) for imperative teardown, and `useEventListener` (same package) for DOM listeners in React — `basalt/no-unregistered-listeners` fails the build on an unpaired `window`/`document` listener. Shortcuts and Escape-for-a-layer go through `useKeybindingScope` from `@workspace/keybindings`, never a raw window listener.

---

## 4. Navigation Model

Desktop workspace app — navigation is **state-driven**, not URL-driven.

The single route is `/` → Main workspace. 🚫 NEVER create a route for
something that should be a tab or panel (graph view, settings, backlinks,
canvas).

---

## 5. Styling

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

## 6. Performance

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
  plus the `editorBenchmarkState.debug` phase timings.
- **Inspecting the running app (agents):** use the agent tool layer
  (`scripts/agent/README.md`) — `bun run agent:doctor`, then `agent:list` and
  `agent:call <tool> '<json>'`. It reads the same stores the UI renders from and
  answers most state questions in one call, without DOM dumps or hand-written
  CDP scripts. Tools are dev/`VITE_BENCH=1` only.
- **The layer grows with the app.** A verification that can only be answered by
  eye, or by a throwaway CDP script, is a missing probe: add or extend the tool
  in the same change, and update `scripts/agent/README.md` plus the
  `basalt-agent-tools` skill — catalog, docs and skill are one contract. New
  surfaces (leaf, render mode, editor behavior) should arrive with the probe
  that proves them.

---

## 7. Commands

```bash
bun run dev          # Electron dev harness: vite + main/preload build + window (repo root)
bun run agent:doctor # Is the agent tool layer usable right now? (`agent:list`, `agent:call`)
bun run lint         # Oxlint (repo root)
bun run test         # Vitest, all projects (repo root)
bun run lint:rust    # cargo clippy -D warnings && cargo test --workspace
cd apps/desktop && bun run typecheck   # TypeScript (renderer + host configs)
bun run build:app    # Production build (release Rust, no bundle)
bun run build:bench  # Bench-enabled production build (VITE_BENCH=1)
bun run build:debug:quick  # Fast debug build
bun run build:debug:quick:bench  # Fast debug build + benchmark commands (VITE_BENCH=1)
bun run build:wasm   # Regenerate graph_sim.wasm + frontmatter WASM
```

Always run `bun run lint && bunx tsc --noEmit` after completing any implementation step.

`bun run lint` also enforces two comment contracts: every
`eslint-disable`/`oxlint-disable` carries a `-- <reason>`
(`scripts/check-suppressions.mjs`), and **normative comments cannot grow** —
`must` / `never` / `always` / `should` / `prefer` / `avoid` / `invariant` in a
comment is a rule no machine checks, so it lives behind a shrink-only per-file
ledger (`scripts/check-comment-norms.mjs`, `scripts/comment-norms.baseline.json`).
Move the norm into a lint rule or CONVENTIONS, delete the comment, then run
`node scripts/check-comment-norms.mjs --update` to tighten the ledger.

Heavy commands (`test`, `lint:rust`, `build:app`, `build:debug:quick`) run under
`scripts/with-limits.sh` — systemd CPU/RAM caps so parallel agents can't
swap-thrash the laptop. `BASALT_LIMITS=0` disables; cargo itself is capped at
6 jobs via `.cargo/config.toml` (override with `cargo -j<N>`).

---

## 8. Architectural Foundation

Core architectural decisions are codified directly in `CONVENTIONS.md` and `docs/conventions/`:
- **Theme tokens**: `--sat-*` CSS Custom Properties for all colors (`CONVENTIONS.md` §5).
- **UI primitives**: shadcn/Radix over raw HTML/Tailwind (`CONVENTIONS.md` §4, §5.3).
- **Navigation**: State-driven navigation within workspace (`/` route only).
- **State**: Zustand for feature state (`CONVENTIONS.md` §3).
- **Rust/TS split**: Heavy compute (parsing, search, indexing) in Rust `crates/`, UI in React (`CONVENTIONS.md` §2).
- **Workbench**: Registry-driven docks (`viewRegistry`) and leaves (`leafRegistry`) (`CONVENTIONS.md` §1.6).
- **Write choke-point**: Atomic self-write marker → disk write → cache/index upsert → rollback (`docs/conventions/rust.md` §11.6).
- **Search**: Tantivy BM25 full-text + Nucleo fuzzy search.
- **Boot & indexing**: Two-tier instant boot via `VaultDb` (redb) ACID cache with generation-checked readiness.
- **Plugin host**: WASM Component Model runtime (`plugins/host/`).
## 9. Cross-Platform Packaging & Windows Runtime Invariants

- 🚫 NEVER assume the packager ships a runtime file implicitly. Everything the app loads at runtime is either inside `apps/desktop/dist/**` (declared in `apps/desktop/electron-builder.yml` → `files`) or the native addon (declared in `extraResources`, because a `.node` binary cannot be `dlopen`ed from inside an asar). Electron's own Chromium assets are shipped by the `electron` dependency — never vendored by hand.
- 🚫 Changing backend deps, native libs, or the host runtime version without auditing all 3 targets (Linux, macOS, Windows) is a hard error.
- Windows release builds have no attached console: early-boot failures MUST surface through the host window (`src/main` logs + an error surface the user can see), never a silent exit.
- Internal paths (note ids, wikilinks, cache keys) MUST use forward-slash virtual paths; native separators only at the OS fs boundary. Rust code MUST use `basalt_types::path_utils::canonicalize` (dunce-backed, strips `\\?\` UNC prefixes) — never bare `Path::canonicalize`.
- A task touching build config, packaging, or native runtimes is NOT complete until the Windows bundle/CI job passes.

## Quick Reference: Where Does It Go?

| I need to...                          | Put it in...                                                                |
| ------------------------------------- | --------------------------------------------------------------------------- |
| Create a visual component             | `packages/ui/src/components/`                                               |
| Add a shadcn primitive                | `packages/ui/src/components/ui/`                                            |
| Shared path operations (`basename`, `dirname`, `stemOf`) | `@workspace/utils` (`src/paths.ts`) |
| Shared formatting (`formatSize`, `formatRelativeTimestamp`) | `@workspace/utils` (`src/format.ts`) |
| Lifecycle cleanup (`DisposableStore`, `useDisposables`, `useEventListener`) | `@workspace/utils` (`src/disposable.ts`, `src/eventListener.ts`) |
| Scoped shortcuts / Escape-in-a-layer (`useKeybindingScope`) | `@workspace/keybindings` (`src/useKeybindingScope.ts`) |
| Add Electron host logic (window/RPC)  | `apps/desktop/src/main/`                                                               |
| Add a renderer↔host method            | `apps/desktop/src/preload/` + `crates/basalt-napi/src/commands/router.rs`              |
| Add tab/pane business logic           | `apps/desktop/src/renderer/features/tabs/`                                             |
| Add editor business logic             | `apps/desktop/src/renderer/features/editor/`                                           |
| Add graph view/leaf UI + engine       | `apps/desktop/src/renderer/features/graph/`                                            |
| Add vault/file-tree business logic    | `apps/desktop/src/renderer/features/vault/`                                            |
| Add calendar leaf (ADR-051)           | `apps/desktop/src/renderer/features/calendar/`                                         |
| Add kanban board (ADR-042)            | `apps/desktop/src/renderer/features/kanban/`                                           |
| Add task widgets (ADR-040)            | `apps/desktop/src/renderer/features/tasks/`                                            |
| Add tag pane/UI logic                 | `apps/desktop/src/renderer/features/tags/`                                             |
| Add drawing leaf (ADR-039)            | `apps/desktop/src/renderer/features/drawing/`                                          |
| Add templates/dailies (ADR-029)       | `apps/desktop/src/renderer/features/templates/`                                        |
| Add PDF export (ADR-024)              | `apps/desktop/src/renderer/features/export/`                                           |
| Add asset health audit                | `apps/desktop/src/renderer/features/assets/`                                           |
| Add calendar compute (Rust)           | `crates/basalt-calendar/`                                                   |
| Wire views + tabs + editor together   | `apps/desktop/src/renderer/shared/`                                                    |
| Register a global keyboard shortcut   | `packages/keybindings/` (keybindings.json)                                  |
| Add a native command handler          | `crates/basalt-napi/src/lib.rs`                                           |
| Add markdown parsing logic            | `crates/basalt-parser/`                                                     |
| Add vault/filesystem operations       | `crates/basalt-vault/`                                                      |
| Add shared Rust domain types          | `crates/basalt-types/`                                                      |
| Add graph/backlinks compute           | `crates/basalt-graph/`                                                      |
| Add canvas business logic / rendering | `apps/desktop/src/renderer/features/canvas/`                                           |
| Add canvas compute (Rust)             | `crates/basalt-canvas/`                                                     |
| Add search/indexing compute           | `crates/basalt-search/`                                                     |
| Add plugin UI / settings / state      | `apps/desktop/src/renderer/features/plugins/`                                          |
| Add plugin host runtime / lifecycle   | `plugins/host/`                                                             |
| Add plugin port adapters (host app)   | `crates/basalt-napi/src/core/plugins/`                                    |
| Add plugin leaf UI (third-party pane) | `<plugin>/ui/` (self-contained bundle, ADR-050 — never `shared/`/`App.css`) |

---

## Git Commit Rules

- 🚫 **NEVER** add a `Co-Authored-By` trailer (or any auto-generated trailer such as `Co-Authored-By: ...`) to commit messages. This is a hard, user-mandated rule — commit messages must carry **no trailers**. When asked to commit, write the message body yourself and omit trailers entirely.

Review is on request only: after a commit, stop. Run `code-review`,
`ponytail-audit`, or `ponytail-review` only when the user asks for them.

---

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues in `github.com/PranavKumar9529desai/Basalt`, driven via the `gh` CLI (PRs are not a triage surface).

### Triage labels

Five canonical roles with default label strings: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`.

### Running app tools

`basalt-agent-tools` (`.agents/skills/basalt-agent-tools/SKILL.md`) — inspect or drive the running app over the agent tool layer instead of writing CDP scripts. Start with `bun run agent:doctor`.

### Review loop

`dual-review` (`.agents/skills/dual-review/SKILL.md`) — "run the code review" means **two separate Beam Free subagents** (code-review's Standards + Spec axes, and the ponytail review), then the parent adjudicates every finding against the code and acts only on the ones it can confirm.

### Domain docs
Single-context layout: the root `CONTEXT.md` is the full domain glossary; `CONVENTIONS.md` holds system-wide decisions and standards.
