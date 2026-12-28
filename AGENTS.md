# Basalt — Agent Rules

> Always loaded into every session with [`ARCHITECTURE.md`](./ARCHITECTURE.md). A rule marked 🚫 is a hard error: stop and fix it. Bar: Obsidian parity, then beat it — sub-16ms typing, <800ms TTI, <150ms search on 25k notes.

## 1. Read order

1. This file + [`ARCHITECTURE.md`](./ARCHITECTURE.md) (both always in context).
2. The one lazy doc that matches the change — not all of them:

| Before you touch… | Read |
| --- | --- |
| any code (baseline) | `bun run lint`; failures in your paths are a hard stop. In a shared checkout, report pre-existing unrelated WIP failures in `Obstruction`; don't fix them or expand scope |
| architecture/design/new module/component/hook/store/service/global/event/data flow | [`docs/adr/README.md`](./docs/adr/README.md) + relevant ADRs; lazy refs [`history.md`](./docs/architecture/history.md), [`enforcement.md`](./docs/architecture/enforcement.md), [`rust-backend.md`](./docs/architecture/rust-backend.md) |
| frontend/TS in `apps/desktop/src/renderer/` or `packages/`; examples | [`CONVENTIONS.md`](./CONVENTIONS.md), [`frontend.md`](./docs/conventions/frontend.md) |
| Rust in `crates/`, `apps/plugins/host/` | [`rust.md`](./docs/conventions/rust.md) |
| layout/module placement; path/format helpers | [`file-org.md`](./docs/conventions/file-org.md), [`shared-utils.md`](./docs/conventions/shared-utils.md) |
| tests; typecheck gates | [`testing.md`](./docs/conventions/testing.md), [`typecheck-gates.md`](./docs/conventions/typecheck-gates.md) |
| reviewing a diff / performance claim | [`review-standards.md`](./docs/conventions/review-standards.md) |
| packaging/release path | [`release-path.md`](./docs/conventions/release-path.md) |
| benchmarks/25k vaults; falsification probes | [`scripts/bench/README.md`](./scripts/bench/README.md), [`performance-work.md`](./docs/conventions/performance-work.md) |
| naming a concept/domain term | [`GLOSSARY.md`](./GLOSSARY.md) |
| dev instances/runtime modes | [`agent-runtime-modes.md`](./docs/conventions/agent-runtime-modes.md) |
| exploratory probes/scratch scripts | [`scratch.md`](./docs/conventions/scratch.md) |
| issues, triage, domain docs | [`issue-tracker.md`](./docs/agents/issue-tracker.md), [`triage-labels.md`](./docs/agents/triage-labels.md), [`domain.md`](./docs/agents/domain.md) |
| quick start | [`README.md`](./README.md) |

Read lazy docs on demand; `ARCHITECTURE.md` is required before design/edits. Grep a detail doc's matching section.

## 2. Interaction boundary

- 🚫 Question → answer only. No edits, no write commands. Mutate only on an explicit action command.
- 🚫 Architecture is frozen: change the architecture only through a new ADR; new work uses tracker tickets. Never extend deleted legacy paths or invent a parallel owner.
- 🚫 Canonical reuse: before adding any module, component, view, service, registry, global, event, store, or persistence path, check [`ARCHITECTURE.md`](./ARCHITECTURE.md) and existing symbols/code; extend the existing canonical owner/seam. Never write a parallel implementation of logic that exists in `crates/`, `packages/app-api`, `features/`, `packages/`, `shared/`, or `app-shell/`. A new module or seam needs proof the existing owner cannot hold it (the deletion test; `ARCHITECTURE.md` §10). A new runtime/session/transport/event/persistence owner requires an ADR.
- 🚫 No legacy code: when a feature, module, or UI is replaced, delete the old implementation in the same change (files, exports, CSS, tests, aliases, adapters). The only compatibility code is persisted-data migration modules.
- 🚫 Lifetimes: host-lifetime services live on `BasaltHost`; vault-lifetime services live on `VaultRuntime`/`AppHub` or register reset/disposal with it. No module-level mutable state outside a host/vault owner. Only `@workspace/app-api` contracts sit below features.
- 🚫 Behavioral probe: never call a bug fixed or a feature working on compilation alone. Run the code and assert runtime output, file bytes, or API payloads. A failed probe stops the work.
- Mistake agents make here: inventing registry/symbol names that don't exist (e.g. `leafRegistry`, `clearThemeCache`) — grep for the symbol before you name it in code or docs.
- Mistake agents make here: adding a route for a tab, panel, graph, settings, backlinks, or canvas — navigation is state-driven; there is no router (one pure-TS `main.ts` entry).

## 3. Commands

```bash
bun run lint                   # gates incl. context-doc + finish-contract checks
bun run test:bounded -- <paths> # exactly these test files
bun run test:affected          # impacted suites in push range
bun run test:project -- <area> # one registered area
bun run lint:rust              # cargo clippy -D warnings + cargo test
cd apps/desktop && bun run typecheck
bun run verify:release         # release branches only: lint + typecheck + full suite (--opt-in)
bun run agent:doctor           # is the agent tool layer usable?
bun run agent:dev [--replace]  # isolated dev instance (detached, auto-discovered)
bun run agent:stop
bun run bench:doctor           # pre-flight for packaged bench runs
bun run bench:prod             # packaged bench (25k vault)
bun run build:wasm             # frontmatter WASM
```

🚫 An agent change never runs the full suite (`bun run test` is CI-owned); the orchestrator's one serial pass carries `--opt-in`. The exception is `bun run verify:release` on a release branch before pushing a tag — see [verification branches](./docs/conventions/testing.md#140-verification-branches).
After an implementation step: `bun run lint` plus typecheck in `apps/desktop`. Delegate worktrees get a real `bun install --frozen-lockfile` first; symlinked `node_modules` is not a valid bootstrap.
Limits: only `lint:rust` wraps `scripts/with-limits.sh` directly; `test` reaches it transitively via `test-command.ts`. `BASALT_LIMITS=0` disables. Agent tools: `bun run agent:list`, `bun run agent:call <tool> '<json>'`, `bun run agent:screenshot --surface <name>`, `bun run agent:run` (§7).

## 4. Architecture

Canonical map, ownership, lifecycle, and reuse triage: [`ARCHITECTURE.md`](./ARCHITECTURE.md) (always read with this file). Architecture is frozen — change it only through a new ADR; new work uses tracker tickets. Dependency direction down only, no cycles: `packages/` (incl. pure `app-api`) → `features/` → `shared/` → `app-shell/`. Layer and registry rules: [`CONVENTIONS.md`](./CONVENTIONS.md) §1–§2.

- 🚫 One app-lifetime `BasaltHost` and one vault-lifetime `VaultRuntime`/`AppHub`; no module-level mutable state outside those owners, no second bus, mirror store, or generic frontend cache.
- 🚫 Rust owns truth and reusable caches; renderer pulls on visible mount and receives only fenced `(coreInstanceId, vaultEpoch)` v5 events through the single `app.events` ingress.
- 🚫 Persistence (ADR-0152): redb `WorkspaceDb` is canonical vault state; `config.json` is app bootstrap tier; vault JSON is import/export only; the Rust write lane is the only note mutation path.

## 5. Frontend hard rules

Full rules: [`CONVENTIONS.md`](./CONVENTIONS.md) §1–§8 + [`frontend.md`](./docs/conventions/frontend.md).

- 🚫 Tokens only: `--sat-*` colors, `sat-type-*`/`--sat-editor-*` type roles; no ad-hoc pixel sizes (`check-tokens.mjs`).
- 🚫 UI primitives: native controls via `vanilla-primitive/` over `@ui-sdk/core`; no React adapters. Never import `@ui-sdk/*` from `apps/` except `@ui-sdk/core/agent` [lint: basalt/no-ui-sdk-imports-in-apps]; no raw buttons [lint: basalt/no-raw-button-in-apps]; no `title=` tooltips. One adapter owns private renderer imports; `.agent.test.ts` parity.
- 🚫 State: pure Vanilla TS, one signal primitive (`@workspace/utils` + `@workspace/ui`); Zustand retired. Local stays local; workspace geometry → imperative `Workspace`; vault data → pull-on-read on visible mount + targeted `app.events`. No mirror stores [lint: basalt/no-mirror-store-fields]; no raw vault listeners [lint: basalt/no-raw-vault-listeners]; no direct vault reads [lint: basalt/no-direct-vault-reads].
- 🚫 Feature contract: `runtime.ts` boot-safe pure, `index.ts` lazy UI only, `types.ts` type-only; pure leaf packages stay React-free; `@workspace/app-api` pure; `@workspace/views` deleted; barrels stay pure (host registers runtimes explicitly).
- 🚫 Workspace/views: `features/workspace` is React/Zustand-free DOM geometry; no `@dnd-kit/*`; one `DragController`. `BasaltView` mounts once per leaf on stable `leaf.contentEl` via `ViewHost`, lazy first-visible, never remounts on move/hide; `OverlayHost` owns modal/picker/notice stacks; `vendorEscapeRoot.tsx` serves only quarantined Excalidraw/XYFlow; no first-party React/Vue/Solid outside `features/canvas`, `features/drawing`, `app-shell/vendorEscapeRoot.tsx` [lint: basalt/no-react-in-workspace-core].
- 🚫 Paths/link identity via `@workspace/utils` and `basalt_types::link_key`; never hand-parse paths/extensions [lint: basalt/no-adhoc-path-parsing] [lint: basalt/no-adhoc-link-resolution].
- 🚫 Adapters stay agent-legible: forward label/state; `ui_snapshot` is a contract (basalt-ui SKILL § Agent surface); document vendor-island coverage limits.

## 6. Performance

Pointer: [`docs/conventions/performance-work.md`](./docs/conventions/performance-work.md) + [`scripts/bench/README.md`](./scripts/bench/README.md). Compare at ≥25k notes only; small-vault numbers are not evidence. Boot/wire/tree/view claims need packaged 25k before/after evidence (TTI, typing, tab switch, tree decode/memory, IPC timings, heap attribution) with stable marks/hooks/probes. No generic frontend cache; caches stay in Rust.

## 7. Inspecting the running app

Pointer: [`scripts/agent/README.md`](./scripts/agent/README.md) + `basalt-agent-tools` skill. Use the agent tool layer (`agent:doctor/list/call/screenshot/run/dev/stop`, §3), not tracked CDP scripts or DOM dumps. 🚫 Never launch/drive the app with raw focus-stealing `hyprctl`/window-focus commands or focus-stealing window switches; use the shared silent off-focus launcher or `bun run agent:dev`. Throwaway scenarios go in the shared scratch store (`~/.local/share/basalt/scratch/PranavKumar9529desai-Basalt/<session>/`, one folder per session), never in the repo or `.basalt`; durable proof becomes an agent tool. Tools are dev/`VITE_BENCH=1` only; adding one updates the catalog, `scripts/agent/README.md`, and the skill together. Start restart/cancellation recovery with the skill's checklist before spawning/editing.

## 8. Packaging & Windows invariants

Pointer: [`docs/conventions/release-path.md`](./docs/conventions/release-path.md). Verified in `apps/desktop/electron-builder.yml`: runtime files ship from `dist/**` (`files: dist/**/*`); the native `.node` addon ships via `extraResources` because it cannot be `dlopen`ed from inside the asar.

## 11. Git

🚫 No `Co-Authored-By` or any auto-generated trailer in commit messages; commit only the change you made. Message: `type(scope): description` with `feat|fix|refactor|chore|docs|style|perf`.

## 12. Local skills

Repo-local skills live under `.agents/skills/`; load the matching skill before acting:

- `basalt-design-engineer` — themes/OKLCH, typography, overlays, chrome, motion, screenshot critique.
- `editor-debugging` — editor structure/measure/perf bugs (`lens_*`, `agent:profile`, layout probe).
- `ui-bottleneck-diagnosis` — frame/phase/attribution reasoning for jank, lag, flicker, layout shift.
- `basalt-agent-tools` — drive the app via the agent tool layer (`agent:doctor/list/call/screenshot/run/dev/stop`).
- `basalt-ui` — `packages/ui` controls over `@ui-sdk/core` (ADR-0136/0151).
- `ui-sdk` — vendored ui-sdk components, behaviors, and agent-readiness docs.

## 12a. Agent decision rules

Pointer only — canonical text: [`docs/conventions/frontend.md`](./docs/conventions/frontend.md) § "T27 Agent Decision Rules" (toggle vs segmented vs radio, combobox policy, alert-dialog semantics, per-row mount budget, sat-token baking, SearchInput-only). Adapter builders: basalt-ui SKILL § "Agent surface" is canonical for keeping controls agent-legible.

## 13. Delegated implementer finish contract

Every delegated implementer inherits this contract from this file — written once, generic; ticket-specific facts (owned paths, integration base, seam) belong in the delegated prompt, not here. Delegated prompts must also name the existing owner/seam reused from `ARCHITECTURE.md`.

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

- Issue tracker: GitHub Issues for `PranavKumar9529desai/Basalt` (via `gh`). See `docs/agents/issue-tracker.md`.
- Triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.
- Domain docs: single-context — root `GLOSSARY.md` plus `docs/adr/`. See `docs/agents/domain.md`.
