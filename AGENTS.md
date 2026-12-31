# Basalt — Agent Rules

> Always loaded into every session. A rule marked 🚫 is a hard error: stop and fix it. Bar: Obsidian parity, then beat it — sub-16ms typing, <800ms TTI, <150ms search on 25k notes.

## 1. Read order

1. This file + [`ARCHITECTURE.md`](./ARCHITECTURE.md) (both always in context).
2. The one lazy doc that matches the change — not all of them:

| Before you touch… | Read |
| --- | --- |
| any code (baseline precondition) | run `bun run lint`; an existing failure is a hard stop |
| architecture, design, new module/component/hook/store/service/global/event, or data flow | [`ARCHITECTURE.md`](./ARCHITECTURE.md) (required), [`docs/adr/README.md`](./docs/adr/README.md) + relevant ADRs |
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

Lazy detail docs are read on demand — not "just in case"; `ARCHITECTURE.md` is not a lazy doc and is required before design or edits. Grep the matching section when a detail doc is long.

## 2. Interaction boundary

- 🚫 Question → answer only. No edits, no write commands. Mutate only on an explicit action command.
- 🚫 Frozen architecture (spec #599, ADR-0149–0153): implement only via tickets #600–#648; never extend legacy paths scheduled for deletion or invent a parallel owner.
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

Locked system map, ownership, lifecycle, and reuse triage: [`ARCHITECTURE.md`](./ARCHITECTURE.md) (always read with this file). ADR freeze: ADR-0149–0153. Layering/registries: [`CONVENTIONS.md`](./CONVENTIONS.md) §1–§2 + ADR paths under `docs/adr/`. Dependency direction down only: `packages/` (incl. pure `app-api`) → `features/` → `shared/` → `app-shell/`. No cycles.

- **Boot/lifecycle:** pure-TS `main.ts` creates one app-lifetime `BasaltHost` (transport/endpoints, shared `app.events`, settings app+vault overlay, command/keybinding factories, appearance/chrome, overlays/notices/recovery, clipboard/DnD, WASM, `HostDevBridge`; no React escape root). A vault path creates one vault-lifetime `VaultRuntime`/`AppHub` before paint; no vault path shows native splash with no runtime. Switch flushes safely (abort/timeout keeps edits), disposes old runtime, activates new vault in Rust, creates runtime before paint; quit shares the flush barrier.
- **Hub/data flow:** `VaultRuntime`/`AppHub` owns vault/tree (`VaultTreeIndex`), `DocumentAuthority` (sole Markdown+non-Markdown lease/dirty/CAS/flush owner), `ViewStateRegistry`, workspace, views, plugins, search, graph sessions, recents, bookmarks, tags, bounded caches. Rust owns truth + reusable caches; v5 direct events feed one `app.events` ingress fenced by `(coreInstanceId, vaultEpoch)`; views pull on visible mount. No generic frontend cache, mirror store, or second bus.
- **Views/workspace:** `features/workspace/core|dnd|persistence` is imperative DOM, no React/Zustand. First-party views are native `BasaltView` mounted by `ViewHost` on stable `leaf.contentEl` (lazy first-visible; no remount on move/hide; full lifecycle). All views including Canvas and Drawing are native imperative `BasaltView`s; `vendorEscapeRoot.tsx` is deleted and `features/drawing/excalidrawMount.ts` is the sole lazy leaf-local `React.createElement(Excalidraw)` adapter (zero JSX / `@vitejs/plugin-react`); first-party React is banned (`check-ui-contract.mjs`).
- **Persistence (ADR-0152):** redb `WorkspaceDb` is canonical vault state (snapshot v5, settings, bookmarks, view state, snippets, tags, recovery, onboarding/theme); `config.json` is app bootstrap tier; vault JSON is import/export only (legacy bookmarks read once when empty, preserved, no writeback). Rust write lane (`commit`/`batch`/`delete`/`rename`) is the only note mutation path; raw fs mutations banned outside lane/choke; settings keys/scopes/defaults are Rust-generated.

## 5. Frontend hard rules

Full rules: [`CONVENTIONS.md`](./CONVENTIONS.md) §3/§5/§7 and [`docs/conventions/frontend.md`](./docs/conventions/frontend.md).

- 🚫 Colors from `--sat-*` tokens only; typography via `sat-type-*` / `--sat-editor-*` roles — no ad-hoc pixel sizes (see `CONVENTIONS.md` §5; stylesheet literal gate in `check-tokens.mjs`).
- 🚫 UI primitives: native controls via `vanilla-primitive/` over `@ui-sdk/core`; no React adapters in first-party packages. Never import `@ui-sdk/*` from `apps/` except agent bridge `@ui-sdk/core/agent` [lint: basalt/no-ui-sdk-imports-in-apps]; no raw buttons [lint: basalt/no-raw-button-in-apps]; no `title=` tooltips. One adapter owns private renderer imports; `.agent.test.ts` parity for every adapter.
- 🚫 State: first-party code is pure Vanilla TS with one signal primitive in `@workspace/utils` + DOM bindings in `@workspace/ui`; Zustand retired. Local state stays local; shared presentation on host/vault controllers; workspace geometry → imperative `Workspace`; vault data → pull-on-read from `app.vault`/`app.endpoints` on visible mount + targeted `app.events`. No mirror stores [lint: basalt/no-mirror-store-fields]; no raw vault listeners [lint: basalt/no-raw-vault-listeners]; no direct vault reads [lint: basalt/no-direct-vault-reads]; no module mutable state outside host/vault owners.
- 🚫 Feature contract: `runtime.ts` boot-safe pure (no React/heavy vendors/side effects), `index.ts` lazy UI only (no runtime re-exports), `types.ts` type-only. Pure leaf packages (`utils`/`commands`/`keybindings`/`icons`/`ui`) stay React-free (`check-package-dependencies.mjs`). `@workspace/app-api` stays pure with forbidden-import checks; `@workspace/views` is deleted.
- 🚫 Workspace/views: `features/workspace` owns DOM geometry with no React/Zustand; no `@dnd-kit/*`; one `DragController`. Native `BasaltView` mounts once per leaf on stable `leaf.contentEl` via `ViewHost`, lazy first-visible, never remounts on move/hide; `OverlayHost` owns modal/picker/notice stacks; `vendorEscapeRoot.tsx` is deleted — Excalidraw mounts only via lazy leaf-local `features/drawing/excalidrawMount.ts` (zero JSX). 7 workspace guardrails run in lint — ADR-0139 §2.8 [lint: basalt/no-react-in-workspace-core].
- 🚫 Paths/link identity via `@workspace/utils` and `basalt_types::link_key`; never hand-parse paths/extensions [lint: basalt/no-adhoc-path-parsing] [lint: basalt/no-adhoc-link-resolution].
- 🚫 Barrels stay pure — host registers feature runtimes explicitly.
- 🚫 Adapters stay agent-legible: forward label/state; `ui_snapshot` is a contract, lookalikes that sever vendor registration are bugs. New adapters ship `.agent.test.ts` (basalt-ui SKILL § Agent surface). Document vendor-island coverage limits.
- 🚫 No React/Vue/Solid/other UI framework in first-party code (`check-ui-contract.mjs` bans `.tsx`/`.jsx` and allowlists React imports only at `features/drawing/excalidrawMount.ts`; zero JSX / `@vitejs/plugin-react`). No second signal implementation.

## 6. Performance

Pointer: [`docs/conventions/performance-work.md`](./docs/conventions/performance-work.md) + [`scripts/bench/README.md`](./scripts/bench/README.md). Compare at ≥25k notes only; small-vault numbers are not evidence. Boot/wire/tree/view claims need packaged 25k before/after evidence (TTI, typing, tab switch, tree decode/memory, IPC timings, heap attribution) with stable marks/hooks/probes. No generic frontend cache; caches stay in Rust.

## 7. Inspecting the running app

Pointer: [`scripts/agent/README.md`](./scripts/agent/README.md) + the `basalt-agent-tools` skill. Use the agent tool layer (`agent:doctor/list/call/screenshot/run/dev/stop`, §3) first, not tracked CDP scripts or DOM dumps. When a scenario cannot be triggered through an existing tool, write the throwaway CDP script under the shared scratch store at `~/.local/share/basalt/scratch/PranavKumar9529desai-Basalt/<session>/` (one folder per session), never inside the repository or a worktree's `.basalt`. Scratch scripts are exploratory and untracked; never promote them as-is. If the check becomes durable proof, add or extend an agent tool instead. Tools are dev/`VITE_BENCH=1` only; adding a tool means updating the catalog, `scripts/agent/README.md`, and the skill in the same change. Recovery after a server restart or cancellation notice starts with the recovery checklist in that skill, before spawning or editing.

## 8. Packaging & Windows invariants

Pointer: [`docs/conventions/release-path.md`](./docs/conventions/release-path.md). Verified in `apps/desktop/electron-builder.yml`: runtime files ship from `dist/**` (`files: dist/**/*`); the native `.node` addon ships via `extraResources` because it cannot be `dlopen`ed from inside the asar.

§9 (navigation) folded into §2; §10 (token economy) cut — its caps are machine-enforced by lint. Numbering preserved so other docs' `AGENTS.md §N` references don't shift.

## 11. Git

🚫 No `Co-Authored-By` or any auto-generated trailer in commit messages; commit only the change you made. Message: `type(scope): description` with `feat|fix|refactor|chore|docs|style|perf`.
- 🚫 Spec worktree cleanup is orchestrator-owned: remove only this run's recorded, merged child worktrees/branches per [worktree cleanup](./docs/agents/worktree-cleanup.md); never glob-delete T3 worktrees or dirty/unmerged work.



## 12. Local skills — `basalt-agent-tools`: inspect or drive the running app over the agent tool layer; `basalt-ui` + vendored `ui-sdk`: build/change `packages/ui` controls (UI SDK seam, ADR-0136).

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
