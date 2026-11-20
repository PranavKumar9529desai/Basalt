# Basalt — Agent Rules

> Always loaded into every session. A rule marked 🚫 is a hard error: stop and fix it.
> Bar: Obsidian parity, then beat it — sub-16ms typing, <800ms TTI, <150ms search on 5k notes.

## 1. Read order

1. This file (always in context).
2. The one lazy doc that matches the change — not all of them:

| Before you touch… | Read |
| --- | --- |
| any code (baseline precondition) | run `bun run lint`; an existing failure is a hard stop |
| React/TS in `apps/desktop/src/renderer/` or `packages/` | [`CONVENTIONS.md`](./CONVENTIONS.md) |
| Rust in `crates/`, `apps/plugins/host/` | [`docs/conventions/rust.md`](./docs/conventions/rust.md) |
| file layout / where a module belongs | [`docs/conventions/file-org.md`](./docs/conventions/file-org.md) |
| path or format helpers | [`docs/conventions/shared-utils.md`](./docs/conventions/shared-utils.md) |
| tests | [`docs/conventions/testing.md`](./docs/conventions/testing.md) |
| naming a concept, domain vocabulary | [`CONTEXT.md`](./CONTEXT.md) |
| orientation, quick start | [`README.md`](./README.md) |

Never read a lazy doc "just in case" — a full read costs more than the task.

## 2. Interaction boundary

- 🚫 Question → answer only. No edits, no write commands. Mutate only on an explicit action command.
- 🚫 No ad-hoc hardcodes or vendor special-cases in core search, parsing, or indexing. Fix ranking weights, parser contracts, or classification at the root.
- 🚫 Canonical reuse: never write a parallel implementation of logic that exists in `crates/` or a backend module. Bridge to or reuse the canonical one.
- 🚫 No legacy code: when a feature, module, or UI is replaced, delete the old implementation in the same change (files, exports, CSS, tests, aliases, adapters). The only compatibility code is persisted-data migration, in one explicit migration module.
- 🚫 Behavioral probe: never call a bug fixed or a feature working on compilation alone. Run the code and assert runtime output, file bytes, or API payloads. A failed probe stops the work.
- 🚫 Seam disclosure: if a boundary (macro coupling, C-ABI) blocks reuse, state the exact obstruction before writing code. Never silently swap hardened logic for toy logic.

## 3. Commands

```bash
bun run dev                    # Electron dev harness (vite + host + window)
bun run lint                   # oxlint + architecture, budget, comment, context-doc gates
bun run test                   # Vitest, all projects
bun run lint:rust              # cargo clippy -D warnings + cargo test
cd apps/desktop && bun run typecheck
bun run build:debug:quick      # fast debug build
bun run build:debug:quick:bench  # same, with benchmark commands (VITE_BENCH=1)
bun run build:app              # production build (release Rust, no bundle)
bun run build:wasm             # graph_sim + frontmatter WASM
bun run agent:doctor           # is the agent tool layer usable?
```

Heavy commands (`test`, `lint:rust`, `build:app`, `build:debug:quick`) run under `scripts/with-limits.sh`; `BASALT_LIMITS=0` disables. Cargo is capped at 6 jobs in `.cargo/config.toml`. After an implementation step: `bun run lint` plus `bunx tsc --noEmit` in `apps/desktop`.

## 4. Architecture

Dependencies point down only: `packages/` → `features/` → `shared/` → `app-shell/` → `routes/`. No cycles.

- **packages/** primitives: props in, DOM out. No host runtime, IPC, business state, stores, or `electron`.
- **features/** one folder per domain (`apps/desktop/src/renderer/features/<name>/`); its `index.ts` is the only public surface. Never import another feature's internals (type-only `types.ts` is the exception), never import `shared/`, `app-shell/`, or `routes/`.
- **shared/** cross-feature orchestration. Anything importing 2+ features lives here. Never imports `app-shell/` or `routes/`.
- **app-shell/** thin layout and chrome glue; mounts providers and registry entries. No orchestration.
- Litmus: renders in an empty page with no backend → `packages/ui/`; one domain → `features/`; wires 2+ features → `shared/`; layout → `app-shell/`.
- Registry-first: dock panels are `viewRegistry` entries, tab content is `leafRegistry` entries (both in `app-shell/registrations.ts`). No `if (leaf.type === …)` switches — capabilities are flags on `LeafDescriptor`.
- Feature shape: `index.ts · types.ts · lib/ · store/ · hooks/ · components/`; commands in `lib/commands.ts`. Max 4 hooks, 2 store files (`core.ts` + `persistence.ts`), 15 barrel exports.
- Barrels are pure: no bare `import "./x"` in an `index.ts` or route entry. Registration lives in `app-shell/contributions.ts`, one `register*()` per module, explicit order.
- Leaf runtimes (`@excalidraw/excalidraw`, `mermaid`, `@codemirror/*`, `@xyflow/*`, `katex`) never statically enter shell/shared/routes — dynamic `import()` only. UI components never export domain constants; keep them in `constants.ts`/`types.ts`.
- Plugins live in `apps/plugins/` (sdk, host, examples), outside `crates/`. A plugin's leaf UI is a self-contained bundled leaf (sandboxed iframe), never `shared/` or `App.css`.

## 5. Frontend hard rules

Detail and examples: [`CONVENTIONS.md`](./CONVENTIONS.md).

- 🚫 Colors: `--sat-*` tokens only. Tailwind for layout/spacing only — no `bg-blue-600`, no hex, no `bg-[#…]`.
- 🚫 Typography: `sat-type-*` role classes and `--sat-editor-*` prose roles. No pixel sizes, `text-xs/sm/base`, or raw font numbers.
- 🚫 shadcn/Radix primitives over raw markup: `Button`, `Dialog`, `ContextMenu`, `Tooltip`. Never import `@base-ui/react/*` from `apps/`; add the missing `packages/ui` wrapper first. Raw elements are allowed only for modal backdrops, the `SplitPane` sash, `InlineTitle`, `<input type="date">`, and editor chrome. No `title=` tooltips.
- 🚫 State: local UI → `useState`; shared UI → Zustand (one store per feature, selector reads, no mirror stores); server/data → `invoke()` in hooks; vault-derived reads → the owning feature store fed by `AppEventBridge`. No effect that copies one store into another.
- 🚫 No webview `localStorage`/`sessionStorage`. Vault state (tabs, panes, docks, expansion, pins) → `WorkspaceDb` (`.basalt/workspace.redb`); app state → `app_data_dir()/config.json`; Obsidian-shared files → `.basalt/bookmarks.json` / `.basalt/hotkeys.json`. Reuse the existing Rust writers.
- 🚫 Lists over ~100 rows virtualize (`@tanstack/react-virtual`); no portal-heavy primitive per row; at most one tooltip per row and only for information the row cannot show.
- Named exports only, no `export default`. No `any` — narrow `unknown`; `interface` for object shapes.
- Paths, extensions, link identity: `basename`, `dirname`, `stemOf`, `is<Kind>Path`, `normalizePath` from `@workspace/utils`; link identity is `basalt_types::link_key`, resolved through `VaultTreeIndex.findLinkTarget`. 🚫 Never append/strip `.md`/`.excalidraw` in TS or hand-parse paths.
- Listeners and teardown: `useKeybindingScope` for shortcuts and Escape-in-a-layer, `useEventListener` for DOM events, `DisposableStore` for imperative cleanup. Escape precedence belongs to the `@workspace/ui` primitive.
- `packages/ui/` never calls `window.basalt.invoke()`.

## 6. Performance

- Heavy compute (parsing, search, indexing) → Rust in `crates/`. Virtualize long lists. Batch `invoke()` calls. Lazy-load non-critical panels.
- Benchmark and compare at ≥25k notes; small-vault numbers are not evidence.
- Note switching never awaits disk writes, indexing, or redb syncs — write-behind cache. Analytical queries reject terms under 3 characters and bound disk scans.
- Editor slowness: palette commands `dev:watchdog`, `dev:watchdog-report`, `dev:editor-benchmark`, `dev:editor-benchmark-isolation` (registered in `shared/commands/devBenchmarks.ts`).

## 7. Inspecting the running app

Use the agent tool layer (`scripts/agent/README.md`), not CDP scripts or DOM dumps: `bun run agent:doctor`, then `agent:list` and `agent:call <tool> '<json>'`. Tools are dev/`VITE_BENCH=1` only. A verification only an eye or a throwaway script can answer is a missing probe: add the tool in the same change, and update `scripts/agent/README.md` plus the `basalt-agent-tools` skill — catalog, docs, and skill are one contract.

## 8. Packaging & Windows invariants

- 🚫 Don't assume the packager ships a runtime file. Runtime files live in `apps/desktop/dist/**` (`apps/desktop/electron-builder.yml` → `files`); the native addon is `extraResources` because a `.node` cannot be `dlopen`ed from inside asar.
- 🚫 Backend deps, native libs, or host runtime changes require auditing Linux, macOS, and Windows. A packaging or native change is not done until the Windows bundle/CI job passes.
- Windows release has no console: early-boot failures surface in the host window, never a silent exit.
- Internal paths use forward slashes; canonicalize with `basalt_types::path_utils::canonicalize` (dunce-backed), never bare `Path::canonicalize`.

## 9. Navigation

Navigation is state-driven; exactly one route (`/`). 🚫 Never add a route for a tab, panel, graph, settings, backlinks, or canvas.

## 10. Token economy (every turn)

- Batch independent tool calls into one turn. Sequential calls only when the next input depends on the previous output.
- Targeted reads (`read path:120-180`), grep/glob/ast_grep for structure, LSP for definitions/references. Never re-read content already in context; never dump a large file to find one symbol.
- One session per task. Start fresh or compact at a task boundary instead of running 300+ request threads.
- Exploration runs on `opencode-go/beam-free` or a `scout` subagent, not the default model.
- New detail goes into a lazy `docs/conventions/*` doc linked from §1 — this file and `CONVENTIONS.md` have byte caps enforced by `scripts/checks/check-context-docs.mjs`.

## 11. Git

- 🚫 No `Co-Authored-By` or any auto-generated trailer in commit messages.
- Commit only the change you made. Review (`code-review`, `ponytail-review`) is on request only.
- Message convention: `type(scope): description` with `feat|fix|refactor|chore|docs|style|perf`.

## 12. Skills, issues, review

- `basalt-agent-tools` — inspect or drive the running app over the agent tool layer.
- `dual-review` — "run the code review" means two Beam Free subagents (standards + spec, and the ponytail review), then adjudicate each finding against the code.
- Issues live in `github.com/PranavKumar9529desai/Basalt` via `gh`; PRs are not a triage surface. Labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`.
- Domain vocabulary: [`CONTEXT.md`](./CONTEXT.md). System decisions: [`CONVENTIONS.md`](./CONVENTIONS.md) and [`docs/conventions/`](./docs/conventions/).
