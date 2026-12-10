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
| running packaged benchmarks / 25k vaults | [`scripts/bench/README.md`](./scripts/bench/README.md) |
| performance work / falsification probes | [`docs/conventions/performance-work.md`](./docs/conventions/performance-work.md) |
| naming a concept, domain vocabulary | [`GLOSSARY.md`](./GLOSSARY.md) |
| dev instances / agent runtime modes | [`docs/conventions/agent-runtime-modes.md`](./docs/conventions/agent-runtime-modes.md) |
| orientation, quick start | [`README.md`](./README.md) |

Never read a lazy doc "just in case" — a full read costs more than the task.

## 2. Interaction boundary

- 🚫 Question → answer only. No edits, no write commands. Mutate only on an explicit action command.
- 🚫 No ad-hoc hardcodes or vendor special-cases in core search, parsing, or indexing. Fix ranking weights, parser contracts, or classification at the root.
- 🚫 Canonical reuse: never write a parallel implementation of logic that exists in `crates/` or a backend module. Bridge to or reuse the canonical one.
- 🚫 No legacy code: when a feature, module, or UI is replaced, delete the old implementation in the same change (files, exports, CSS, tests, aliases, adapters). The only compatibility code is persisted-data migration, in one explicit migration module.
- 🚫 Behavioral probe: never call a bug fixed or a feature working on compilation alone. Run the code and assert runtime output, file bytes, or API payloads. A failed probe stops the work.
- 🚫 Seam disclosure: if a boundary (macro coupling, C-ABI) blocks reuse, state the exact obstruction before writing code. Never silently swap hardened logic for toy logic.
- Final report opens with one sentence of net measured change against the goal, then the scorecard; documentation, reviews and verification are non-gains.

## 3. Commands

```bash
bun run dev                    # Electron dev harness (vite + host + window)
bun run lint                   # oxlint + architecture, budget, comment, context-doc gates
bun run test:bounded -- <paths> # agent changes: exactly these test files
bun run test:affected          # agent changes: impacted suites in push range
bun run test:project -- <area> # agent changes: one registered area
bun run verify:release         # release branches only: lint + typecheck + full suite (--opt-in)
bun run test                   # CI-owned full suite (all projects); opt-in outside CI
bun run lint:rust              # cargo clippy -D warnings + cargo test
cd apps/desktop && bun run typecheck
bun run build:debug:quick      # fast debug build
bun run build:debug:quick:bench  # same, with benchmark commands (VITE_BENCH=1)
bun run build:bench            # unpacked VITE_BENCH=1 packaged binary
bun run build:bench:fast       # fast TS/renderer refresh for bench binary
bun run bench:doctor           # pre-flight check for packaged bench runs
bun run bench:prod             # run packaged bench (25k vault, phase watchdog)
bun run bench:editor-isolation # canonical 25k editor-isolation archive run
bun run bench:scorecard        # paired scorecard generator/checker
bun run build:app              # production build (release Rust + Linux package)
bun run build:wasm             # graph_sim + frontmatter WASM
bun run agent:doctor           # is the agent tool layer usable?
bun run agent:dev              # launch isolated dev instance (detached, auto-discovered)
```

Agent changes run the bounded verification set; CI and the orchestrator own the one authoritative full suite — see [verification branches](./docs/conventions/testing.md#140-verification-branches).
🚫 An agent change never runs the full suite; the orchestrator's one serial pass carries the explicit `--opt-in`. The one exception is `bun run verify:release` on a release branch before pushing a tag.

Heavy commands (`test`, `lint:rust`, `build:app`, `build:debug:quick`) run under `scripts/with-limits.sh`; `BASALT_LIMITS=0` disables. Cargo is capped at 6 jobs in `.cargo/config.toml`. After an implementation step: `bun run lint` plus `bun run typecheck` in `apps/desktop`. Delegate worktrees get a real `bun install --frozen-lockfile` before lint or typecheck; symlinked `node_modules` is not a valid bootstrap.

## 4. Architecture

Dependencies point down only: `packages/` → `features/` → `shared/` → `app-shell/` → `routes/`. No cycles.

- **packages/** primitives: props in, DOM out. No host runtime, IPC, business state, stores, or `electron`.
- **features/** one folder per domain (`apps/desktop/src/renderer/features/<name>/`); its `index.ts` is the only public surface. No cross-feature imports except type-only `types.ts`, never re-exported.
- **shared/** cross-feature orchestration: anything importing 2+ features lives here. Never imports `app-shell/` or `routes/`.
- **app-shell/** thin layout and chrome glue; mounts providers and registry entries. No orchestration.
- Litmus: renders in an empty page with no backend → `packages/ui/`; one domain → `features/`; wires 2+ features → `shared/`; layout → `app-shell/`.
- 🚫 Leaf runtimes (`@excalidraw/excalidraw`, `mermaid`, `@codemirror/*`, `@xyflow/*`, `katex`) never statically enter shell/shared/routes — dynamic `import()` only. UI components export no domain constants.
- Plugins live in `apps/plugins/` (sdk, host, examples), outside `crates/`. A plugin's leaf UI is a self-contained bundled leaf (sandboxed iframe), never `shared/` or `App.css`.

Layer contracts, feature shape, budgets, registry-first and pure barrels: [`CONVENTIONS.md`](./CONVENTIONS.md) §1–§2. Folder map: [`docs/conventions/file-org.md`](./docs/conventions/file-org.md).

## 5. Frontend hard rules

Full rules and examples: [`CONVENTIONS.md`](./CONVENTIONS.md) §5 and [`docs/conventions/frontend.md`](./docs/conventions/frontend.md).

- 🚫 Colors from `--sat-*` tokens only; Tailwind for layout/spacing. 🚫 Typography via `sat-type-*` and `--sat-editor-*` roles — no pixel sizes or Tailwind's named ramp.
- 🚫 shadcn primitives over raw markup; never import `@ui-sdk/*` from `apps/` (except the agent bridge, ADR-0130). No `title=` tooltips. Raw elements only for the documented chrome exceptions.
- 🚫 State: local → `useState`, shared UI → one Zustand store per feature with selector reads, server/data → `invoke()` in hooks, vault-derived → the owning feature store fed by `AppEventBridge`. No mirror stores or sync effects.
- 🚫 No webview `localStorage`/`sessionStorage` for persisted state — reuse the Rust writers (`WorkspaceDb`, `app_data_dir()/config.json`, `.basalt/*.json`).
- 🚫 Virtualize lists over ~100 rows; at most one tooltip per row; no portal-heavy primitive per row.
- Named exports only; no `any` (narrow `unknown`); `interface` for object shapes.
- Paths and link identity use `@workspace/utils` helpers and `basalt_types::link_key`; 🚫 never append/strip extensions or hand-parse paths in TS.
- Listeners: `useKeybindingScope`, `useEventListener`, `DisposableStore`; Escape precedence belongs to `@workspace/ui`. `packages/ui/` never calls `invoke()`.

## 6. Performance

- Heavy compute (parsing, search, indexing) → Rust in `crates/`. Virtualize long lists. Batch `invoke()` calls. Lazy-load non-critical panels.
- Benchmark and compare at ≥25k notes (`bun run bench:prod`, `scripts/bench/fixture-vault.ts`); small-vault numbers are not evidence.
- Note switching never awaits disk writes, indexing, or redb syncs — write-behind cache. Analytical queries reject terms under 3 characters and bound disk scans.
- Editor slowness: palette commands `dev:watchdog`, `dev:watchdog-report`, `dev:editor-benchmark`, `dev:editor-benchmark-isolation` (registered in `shared/commands/devBenchmarks.ts`).

## 7. Inspecting the running app

Use the agent tool layer (`scripts/agent/README.md`), not CDP scripts or DOM dumps: `bun run agent:doctor`, `agent:list`, `agent:call <tool> '<json>'`, `agent:screenshot --surface <name>`, and `agent:run`. Launch or recycle isolated dev instances with `bun run agent:dev [--replace]` and `bun run agent:stop` (see [`docs/conventions/agent-runtime-modes.md`](./docs/conventions/agent-runtime-modes.md)). Tools are dev/`VITE_BENCH=1` only. A verification only an eye or a throwaway script can answer is a missing probe: add the tool in the same change, and update `scripts/agent/README.md` plus the `basalt-agent-tools` skill — catalog, docs, and skill are one contract.

## 8. Packaging & Windows invariants

- 🚫 Don't assume the packager ships a runtime file. Runtime files live in `apps/desktop/dist/**` (`apps/desktop/electron-builder.yml` → `files`); the native addon is `extraResources` because a `.node` cannot be `dlopen`ed from inside asar.
- 🚫 Backend deps, native libs, or host runtime changes require auditing Linux, macOS, and Windows. A packaging or native change is not done until the Windows bundle/CI job passes.
- Windows release has no console: early-boot failures surface in the host window, never a silent exit.
- Internal paths use forward slashes; canonicalize with `basalt_types::path_utils::canonicalize` (dunce-backed), never bare `Path::canonicalize`.

## 9. Navigation

Navigation is state-driven; exactly one route (`/`). 🚫 Never add a route for a tab, panel, graph, settings, backlinks, or canvas.

## 10. Token economy (every turn)

- Batch independent tool calls into one turn. Sequential calls only when the next input depends on the previous output.
- Targeted reads (with line ranges), grep/glob for structure. Never re-read content already in context; never dump a large file to find one symbol.
- One session per task. Start fresh or compact at a task boundary instead of running 300+ request threads.
- New detail goes into a lazy `docs/conventions/*` doc linked from §1 — this file and `CONVENTIONS.md` have byte caps enforced by `scripts/checks/check-context-docs.mjs`.

## 11. Git

- 🚫 No `Co-Authored-By` or any auto-generated trailer in commit messages.
- Commit only the change you made. Reviews are on request.
- Message convention: `type(scope): description` with `feat|fix|refactor|chore|docs|style|perf`.

## 12. Local skills

- `basalt-agent-tools` — inspect or drive the running app over the agent tool layer.
- `basalt-ui` — build/change `packages/ui` controls or consume its primitives (UI SDK seam, cheat-sheet, verification).
- `ui-sdk` — vendored upstream skill (vercel-labs/ui, matches the 0.1.0-beta.24 pin); do not edit, re-vendor on bump.

## 13. Delegated implementer finish contract

Every delegated implementer inherits this contract from this file. It is written
once and is generic; ticket-specific facts (owned paths, integration base, seam)
belong in the delegated prompt, not here.

<!-- finish-contract:start -->
Commit only the paths you own. Merge the integration tip. Run the bounded
verification set for the paths you own; CI and the orchestrator own the one full
suite (see [verification branches](./docs/conventions/testing.md#140-verification-branches)).
End the turn with exactly the four report fields below.

Report fields: SHA, Base, Checks, Obstruction.

SHA: <full commit sha>
Base: <integration tip merged>
Checks: lint=pass|fail, typecheck=pass|fail, tests=<explicit files>
Obstruction: none | <one line>

No live command: 🚫 never end a turn while a command is still running — wait for
it, or stop it and report what is already known. Never defer the report to a turn
that may never come.
<!-- finish-contract:end -->

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues for `PranavKumar9529desai/Basalt` (via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical roles use their own names: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` plus `docs/adr/`. See `docs/agents/domain.md`.
