# ADR-081: Zero-Leak Entry Graph, Early Zero-Wait IPC, and Staggered Post-Paint Execution

- **Status:** Proposed
- **Deciders:** Basalt Core
- **Consulted:** `apps/desktop`, `@workspace/editor`, `@workspace/ui`, `packages/views`, `crates/basalt-vault`
- **Extends:** ADR-077 (Entry Architecture Modernization)
- **Supersedes:** —

---

## Context and Problem Statement

Basalt's boot benchmark on warm and cold vaults revealed that frontend initialization dominates Time-To-Interactive (TTI):

| Milestone / Metric | Measured (ms) | Target | Diagnostic Root Cause |
|---|---|---|---|
| JS bundle fetch + eval | **160.70** | < 60 | Leaked CodeMirror 6 + Lezer AST grammar into entry chunk |
| Backend IPC round-trip | **79.70** | 0.00 | Late `invoke("boot")` at $t=191\text{ ms}$ inside router loader |
| React Shell Commit | **131.50** | < 20 | Monolithic initial mount + trampoline spinner unmount |
| Shell commit $\to$ Frame 1 | **34.10** | < 16 | Synchronous reflow + DOM generation |
| rAF Frame 2 $\to$ 3 Inter-arrival | **267.00** | < 16 | **Catastrophic Post-Paint Stall:** 8 dynamic chunk preloads colliding with `EditorView` |
| Webview TTI | **570.20** | < 800 | Full boot pipeline |

### User Invariant: No Skeletons for App Chrome & Editor
An Obsidian-class desktop Markdown workspace must feel like a native desktop binary (VS Code, Obsidian, Sublime), not a web app.
- **Rule:** Absolute prohibition of skeleton placeholders or pulsing gray cards for the workspace window, ribbon, tab bar, leaf header, or editor pane.
- **Exception:** `FileTree` inside the 240px left dock retains its lightweight Suspense skeleton *only* during cold 25,000-note disk traversals. On warm boots, tree bytes arrive before commit, rendering real tree nodes on Frame 1 without skeleton flash.

---

## Forensic Analysis

### 1. The Entry Bundle Leak
`packages/editor/src/index.ts` co-located heavy runtime factories (`createEditorExtensions`, `readingExtensions`) with pure regular-expression helpers (`hasLeadingFrontmatter`, `splitLeadingFrontmatter`, `buildTaskLine`).
- `features/export/index.ts` eagerly imported `./lib/commands`, which imported `findActiveMarkdownEditor` from `@workspace/editor`. In addition, `contentFeatures.ts` imported `hasLeadingFrontmatter` from `@workspace/editor`.
- `features/templates/index.ts` exported `createTemplatePaletteStep` from `./lib/commands`, which imported `findActiveMarkdownEditor` from `@workspace/editor`.
- `app-shell/Overlays.tsx` and `shared/workspacePersistence.ts` imported from `features/export` and `features/templates`.
- Rollup emitted static named imports from `editor-controller` into `index-*.js`, which statically imported `codemirror-vendor`. This forced Chromium to parse and evaluate the entire CodeMirror and Lezer AST engine before `main.tsx` evaluated.

### 2. The 190ms Idle IPC Gap
`index.html` evaluated at $t=0\text{ ms}$. Script fetch and evaluation consumed 160ms, and router bootstrap took 30ms. Only at $t=191\text{ ms}$ did `Route.loader` dispatch `invoke("boot")`, leaving the backend idle for nearly 200ms and forcing the user to watch a "Loading vault…" spinner for 80ms while Rust opened the vault database.

### 3. The Backend Session Race
Attempting to run `invoke("boot")` and `invoke("get_vault_tree")` concurrently in an uncoordinated manner triggers a race in `crates/basalt-vault`: `get_vault_tree` checks `state.session()?`. If it arrives before `perform_boot` writes the active session, it errors with `AppError::NoVault` or falls back to a 25k-note synchronous disk traversal.

### 4. Post-Paint V8 Stampede
In `WorkspaceShell.tsx`, Frame 0 rAF called `scheduleDeferredPreloads()`. This triggered `requestIdleCallback`, firing 8 concurrent dynamic imports (`editorCommands`, `tableCommands`, `tasks/lib/commands`, `templates/lib/commands`, `QuickSwitcher`, `SearchModal`, `settings/registrations`, `devBenchmarks`).
Simultaneously, `prefetchEditorChunk()` finished and mounted `EditorView`. V8 was saturated compiling 9 chunks simultaneously, freezing the event loop for **267.0 ms**.

---

## Decision and Architecture

### 1. Entry Graph Isolation: `@workspace/editor/pure`
- Create `packages/editor/src/pure/` containing zero CodeMirror, Lezer, DOM, or React imports.
- Expose `@workspace/editor/pure` in `packages/editor/package.json`.
- Move `hasLeadingFrontmatter`, `splitLeadingFrontmatter`, `buildTaskLine`, and checkbox helpers into `pure/`.
- Remove side-effect command imports from `features/export/index.ts` and `features/templates/index.ts`. Command registrations are moved exclusively to deferred idle scheduling.
- Deep-import stores (`features/export/store`, `features/templates/store`) in `Overlays.tsx` and `workspacePersistence.ts`.

### 2. Zero-Wait Early IPC at Document Head
In `apps/desktop/index.html` `<head>`:
- Dispatch `invoke("boot")` immediately at $t=0$.
- Safely chain tree retrieval after `boot` resolves to guarantee `state.session` availability without racing:
  ```js
  const bootPromise = invoke("boot").catch(() => null);
  const treePromise = bootPromise.then((b) =>
    b && b.vault_path ? invoke("get_vault_tree") : []
  ).catch(() => []);
  window.__BASALT_EARLY_IPC__ = { bootPromise, treePromise };
  ```
- In `routes/index.tsx`, consume and delete `window.__BASALT_EARLY_IPC__` as a destructive one-time token (falling back cleanly on HMR and vault switches).

### 3. Fast First Commit (< 15ms)
- Remove `pendingComponent` from `routes/index.tsx`. Because `bootPromise` is pre-warmed at $t=0$, `Route.loader` resolves synchronously on first pass.
- Render the real geometric shell synchronously (ribbon, header band, tabs, empty pane surface).
- Defer mounting `<Overlays />` (which carries 11 modal store subscriptions) until after Frame 1 paints.
- Retain `<Suspense fallback={<FileTreeSkeleton />}>` exclusively inside the left dock sidebar. On warm boots, tree bytes arrive early, rendering real nodes on Frame 1. On cold 25k disk walks, only the sidebar shows a skeleton, while the rest of the workspace remains native and interactive.

### 4. Sequenced Post-Paint Frame Pipeline
- **Frames 1–2 (Dedicated Editor Lane):** Main thread is reserved 100% for `EditorView` compilation, document parsing, and first editor paint. Zero preloads allowed.
- **Frames 3–4:** Priority command registrations (`editorCommands`, `tableCommands`) execute via `scheduler.postTask(..., { priority: "background" })` with cooperative yielding.
- **Frame 5+ / User Interaction:** Drop speculative modal preloading (`QuickSwitcher`, `SearchModal`). Both are `React.lazy()` and compile from Chromium local cache in $<10\text{ ms}$ upon hotkey trigger (`Mod+O`).

---

## Consequences & Verification

- **TTI Target:** Reduces webview TTI from 570.2 ms to ~100–130 ms.
- **Bundle Size:** Eliminates ~350 kB of CodeMirror/Lezer code from the entry script.
- **Frame Stability:** Eliminates the 267ms Frame 2 $\to$ 3 freeze, maintaining clean 60fps interaction during boot.
- **Verification:**
  1. `assertCleanEntryPreload` build gate passes with zero leaked editor chunks.
  2. `bun run check:size` and `bun run lint && cd apps/desktop && bunx tsc --noEmit`.
  3. `VITE_BENCH=1` boot report written to `/tmp/basalt-reports/tti-report.md`.
