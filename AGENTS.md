# Basalt — Agent Rules

> Always loaded with [`ARCHITECTURE.md`](./ARCHITECTURE.md). Rules marked 🚫 are hard stops. Lint, hooks, and CI enforce syntactic, token, UI, layer, commit-message, and dependency rules — this file covers only what tooling cannot.

## 1. Read order

Read only the lazy doc or skill matching your change:

| Before you touch… | Read |
| --- | --- |
| any code (baseline) | `bun run lint` (`OX` + contract gates). In a shared checkout, report unrelated WIP failures — don't edit or revert them |
| architecture / new module / data flow | [`ARCHITECTURE.md`](./ARCHITECTURE.md) + [`docs/adr/README.md`](./docs/adr/README.md) |
| frontend / TS / `packages/` | [`CONVENTIONS.md`](./CONVENTIONS.md), [`docs/conventions/frontend.md`](./docs/conventions/frontend.md), `basalt-ui` / `ui-sdk` / `basalt-design-engineer` skills |
| Rust (`crates/`, `apps/plugins/host/`) | [`docs/conventions/rust.md`](./docs/conventions/rust.md) |
| file layout / shared utils | [`docs/conventions/file-org.md`](./docs/conventions/file-org.md), [`docs/conventions/shared-utils.md`](./docs/conventions/shared-utils.md) |
| tests / typecheck gates | [`docs/conventions/testing.md`](./docs/conventions/testing.md), [`docs/conventions/typecheck-gates.md`](./docs/conventions/typecheck-gates.md) |
| diff / perf review | [`docs/conventions/review-standards.md`](./docs/conventions/review-standards.md) |
| live app / screenshots / editor bugs | `basalt-agent-tools` / `editor-debugging` / `ui-bottleneck-diagnosis` skills, [`scripts/agent/README.md`](./scripts/agent/README.md) |
| benchmarks / ≥25k vaults | [`docs/conventions/performance-work.md`](./docs/conventions/performance-work.md), [`scripts/bench/README.md`](./scripts/bench/README.md) |
| packaging / release | [`docs/conventions/release-path.md`](./docs/conventions/release-path.md) |
| delegated implementers | [`docs/agents/implementer-contract.md`](./docs/agents/implementer-contract.md) |
| issues / triage / domain terms | [`docs/agents/issue-tracker.md`](./docs/agents/issue-tracker.md), [`docs/agents/triage-labels.md`](./docs/agents/triage-labels.md), [`GLOSSARY.md`](./GLOSSARY.md) |

## 2. Hard rules (not lint-enforced)

- 🚫 **Question → answer only.** No edits or write commands on discussion/measurement turns. Mutate only on an explicit action command.
- 🚫 **No focus stealing.** Never run raw `hyprctl` or window-focus commands; launch isolated instances via `bun run agent:dev` (silent off-focus) and inspect via `agent:*` tools.
- 🚫 **Testing budget.** Never run the full suite (`bun run test` is CI-owned). Use `bun run test:bounded -- <paths>`, then `bun run lint` and `cd apps/desktop && bun run typecheck`. Fresh worktrees require a real `bun install --frozen-lockfile`.
- 🚫 **Behavioral probe.** Never call a bug fixed or a feature working on compilation alone — run the code/app and assert runtime output, file bytes, or API payloads.
- 🚫 **Canonical reuse & no legacy code.** Architecture is frozen (change only via ADR). Extend the existing owner/seam from `ARCHITECTURE.md` and delete replaced code in the same change.
- 🚫 **Scratch hygiene.** Throwaway probes live in `~/.local/share/basalt/scratch/PranavKumar9529desai-Basalt/<session>/`, never in the repo or `.basalt`. Promote durable proof to an agent tool.
- Grep before naming any registry/symbol (`leafRegistry`, etc.) — navigation is state-driven (no router).

## 3. Quick pointers

- **Repo:** GitHub Issues `PranavKumar9529desai/Basalt` (`gh`). Triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`.
- **Benchmarks (§6):** compare at ≥25k notes only; small-vault numbers are not evidence.
- **Git:** `.githooks/commit-msg` enforces `type(scope): description` and bans `Co-Authored-By`. Spec worktree cleanup is orchestrator-owned: remove only this run's recorded, merged child worktrees/branches per [worktree cleanup](./docs/agents/worktree-cleanup.md); never glob-delete T3 worktrees or dirty/unmerged work.
