# Basalt — Agent Rules

> Always loaded into every session. A rule marked 🚫 is a hard error: stop and fix it. Bar: Obsidian parity, then beat it — sub-16ms typing, <800ms TTI, <150ms search on 25k notes.

## 1. Read order

1. This file (always in context).
2. The one lazy doc that matches the change — not all of them:

| Before you touch… | Read |
| --- | --- |
| any code (baseline precondition) | run `bun run lint`; an existing failure is a hard stop |
| React/TS in `apps/desktop/src/renderer/` or `packages/`; frontend examples/rationale | [`CONVENTIONS.md`](./CONVENTIONS.md), [`docs/conventions/frontend.md`](./docs/conventions/frontend.md) |
| Rust in `crates/`, `apps/plugins/host/` | [`docs/conventions/rust.md`](./docs/conventions/rust.md) |
| file layout / module placement; path or format helpers | [`docs/conventions/file-org.md`](./docs/conventions/file-org.md), [`docs/conventions/shared-utils.md`](./docs/conventions/shared-utils.md) |
| tests; typecheck failures / which gate is authoritative | [`docs/conventions/testing.md`](./docs/conventions/testing.md), [`docs/conventions/typecheck-gates.md`](./docs/conventions/typecheck-gates.md) |
| reviewing a diff / performance claim in review | [`docs/conventions/review-standards.md`](./docs/conventions/review-standards.md) |
| packaging / release path | [`docs/conventions/release-path.md`](./docs/conventions/release-path.md) |
| packaged benchmarks / 25k vaults; performance work / falsification probes | [`scripts/bench/README.md`](./scripts/bench/README.md), [`docs/conventions/performance-work.md`](./docs/conventions/performance-work.md) |
| naming a concept, domain vocabulary | [`GLOSSARY.md`](./GLOSSARY.md) |
| dev instances / agent runtime modes | [`docs/conventions/agent-runtime-modes.md`](./docs/conventions/agent-runtime-modes.md) |
| throwaway exploratory probes / scratch scripts | [`docs/conventions/scratch.md`](./docs/conventions/scratch.md) |
| issues, triage, or domain docs | [`docs/agents/issue-tracker.md`](./docs/agents/issue-tracker.md), [`docs/agents/triage-labels.md`](./docs/agents/triage-labels.md), [`docs/agents/domain.md`](./docs/agents/domain.md) |
| orientation, quick start | [`README.md`](./README.md) |

Never read a lazy doc "just in case" — a full read costs more than the task.

## 2. Interaction boundary

- 🚫 Question → answer only. No edits, no write commands. Mutate only on an explicit action command.
- 🚫 Canonical reuse: never write a parallel implementation of logic that exists in `crates/` or a backend module. Bridge to or reuse the canonical one.
- 🚫 No legacy code: when a feature, module, or UI is replaced, delete the old implementation in the same change (files, exports, CSS, tests, aliases, adapters). The only compatibility code is persisted-data migration, in one explicit migration module.
- 🚫 Behavioral probe: never call a bug fixed or a feature working on compilation alone. Run the code and assert runtime output, file bytes, or API payloads. A failed probe stops the work.
- Mistake agents make here: inventing registry/symbol names that don't exist (e.g. `leafRegistry`, `clearThemeCache`) — grep for the symbol before you name it in code or docs.
- Mistake agents make here: adding a route for a tab, panel, graph, settings, backlinks, or canvas — navigation is state-driven; exactly one route (`/`).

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
bun run build:wasm             # graph_sim + frontmatter WASM
```

🚫 An agent change never runs the full suite (`bun run test` is CI-owned); the orchestrator's one serial pass carries `--opt-in`. The exception is `bun run verify:release` on a release branch before pushing a tag — see [verification branches](./docs/conventions/testing.md#140-verification-branches).
After an implementation step: `bun run lint` plus typecheck in `apps/desktop`. Delegate worktrees get a real `bun install --frozen-lockfile` first; symlinked `node_modules` is not a valid bootstrap.
Limits: only `lint:rust` wraps `scripts/with-limits.sh` directly; `test` reaches it transitively via `test-command.ts`. `BASALT_LIMITS=0` disables. Agent tools: `bun run agent:list`, `bun run agent:call <tool> '<json>'`, `bun run agent:screenshot --surface <name>`, `bun run agent:run` (§7).

## 4. Architecture

Layering/registries: [`CONVENTIONS.md`](./CONVENTIONS.md) §1–§2 + ADR paths under `docs/adr/`. Dependency direction down only: `packages/` → `features/` → `shared/` → `app-shell/` → `routes/`. No cycles.

Workspace shell (ADR-0139): `features/workspace/core|dnd|persistence` is imperative DOM with no React; leaf views stay React through `LeafPortalHost` portals into `leaf.contentEl`. The headless `App` hub (`shared/app/`) owns events, transport, vault, metadata, workspace, views, commands, keymap and settings, and disposes through one `DisposableStore`.

## 5. Frontend hard rules

Full rules: [`CONVENTIONS.md`](./CONVENTIONS.md) §3/§5/§7 and [`docs/conventions/frontend.md`](./docs/conventions/frontend.md).

- 🚫 Colors from `--sat-*` tokens only; typography via `sat-type-*` / `--sat-editor-*` roles — no pixel sizes [lint: basalt/no-adhoc-font-size].
- 🚫 shadcn-style wrappers on UI SDK inside `packages/ui/`; never import `@ui-sdk/*` from `apps/` (except the agent bridge, ADR-0136) [lint: basalt/no-ui-sdk-imports-in-apps]; no raw buttons in `apps/` [lint: basalt/no-raw-button-in-apps]; no `title=` tooltips.
- 🚫 State: local → `useState`, shared presentation → one Zustand store per feature (selector reads), workspace geometry → the imperative `Workspace` tree, vault/metadata → pull-on-read from `app.vault`/`app.metadata` on mount plus targeted `app.events` invalidation. No mirror stores or sync effects [lint: basalt/no-mirror-store-fields]; no raw vault listeners [lint: basalt/no-raw-vault-listeners]; no direct vault reads [lint: basalt/no-direct-vault-reads].
- 🚫 Workspace shell is imperative: `features/workspace/core|dnd|persistence` build DOM, own geometry and carry no React; every leaf view stays React inside `LeafPortalHost` (`createPortal(<LeafView leaf={leaf} />, leaf.contentEl)`), so a move reparents DOM instead of remounting (ADR-0139). No `@dnd-kit/*`; one pointer `DragController`. The 7 workspace guardrails (5 oxlint rules + CSS-contract and barrel-surface checks) run in `bun run lint` — contract: ADR-0139 §2.8 [lint: basalt/no-react-in-workspace-core].
- 🚫 Paths/link identity via `@workspace/utils` and `basalt_types::link_key`; never hand-parse paths or append/strip extensions [lint: basalt/no-adhoc-path-parsing] [lint: basalt/no-adhoc-link-resolution].
- 🚫 Barrels stay pure — no side-effectful barrels.
- 🚫 Adapters stay agent-legible: render vendor parts and forward label/state — the `ui_snapshot` descriptor is a contract, and a hand-rolled lookalike that severs vendor registration is a correctness bug. New adapters ship an `.agent.test.tsx` (canonical: basalt-ui SKILL § Agent surface).

## 6. Performance

Pointer: [`docs/conventions/performance-work.md`](./docs/conventions/performance-work.md) + [`scripts/bench/README.md`](./scripts/bench/README.md). Benchmark and compare at ≥25k notes only; small-vault numbers are not evidence.

## 7. Inspecting the running app

Pointer: [`scripts/agent/README.md`](./scripts/agent/README.md) + the `basalt-agent-tools` skill. Use the agent tool layer (`agent:doctor/list/call/screenshot/run/dev/stop`, §3) first, not tracked CDP scripts or DOM dumps. When a scenario cannot be triggered through an existing tool, write the throwaway CDP script under the shared scratch store at `~/.local/share/basalt/scratch/PranavKumar9529desai-Basalt/<session>/` (one folder per session), never inside the repository or a worktree's `.basalt`. Scratch scripts are exploratory and untracked; never promote them as-is. If the check becomes durable proof, add or extend an agent tool instead. Tools are dev/`VITE_BENCH=1` only; adding a tool means updating the catalog, `scripts/agent/README.md`, and the skill in the same change. Recovery after a server restart or cancellation notice starts with the recovery checklist in that skill, before spawning or editing.

## 8. Packaging & Windows invariants

Pointer: [`docs/conventions/release-path.md`](./docs/conventions/release-path.md). Verified in `apps/desktop/electron-builder.yml`: runtime files ship from `dist/**` (`files: dist/**/*`); the native `.node` addon ships via `extraResources` because it cannot be `dlopen`ed from inside the asar.

§9 (navigation) folded into §2; §10 (token economy) cut — its caps are machine-enforced by lint. Numbering preserved so other docs' `AGENTS.md §N` references don't shift.

## 11. Git

🚫 No `Co-Authored-By` or any auto-generated trailer in commit messages; commit only the change you made. Message: `type(scope): description` with `feat|fix|refactor|chore|docs|style|perf`.



## 12. Local skills — `basalt-agent-tools`: inspect or drive the running app over the agent tool layer; `basalt-ui` + vendored `ui-sdk`: build/change `packages/ui` controls (UI SDK seam, ADR-0136).

## 12a. Agent decision rules

Pointer only — canonical text: [`docs/conventions/frontend.md`](./docs/conventions/frontend.md) § "T27 Agent Decision Rules" (toggle vs segmented vs radio, combobox policy, alert-dialog semantics, per-row mount budget, sat-token baking, SearchInput-only). Adapter builders: basalt-ui SKILL § "Agent surface" is canonical for keeping controls agent-legible.

## 13. Delegated implementer finish contract

Every delegated implementer inherits this contract from this file — written once, generic; ticket-specific facts (owned paths, integration base, seam) belong in the delegated prompt, not here.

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
