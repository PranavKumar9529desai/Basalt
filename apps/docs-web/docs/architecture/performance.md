---
sidebar_position: 6
---

# Performance Architecture

The binding performance targets and current measured system design are
maintained in [`ARCHITECTURE.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md),
[`docs/conventions/performance-work.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/conventions/performance-work.md),
and [`scripts/bench/README.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/scripts/bench/README.md). Claims
must come from the committed benchmark records under `docs/benchmarks/`, not
from this summary page.

## Standing design constraints

- **Targets:** sub-16ms typing, &lt;800ms TTI, &lt;150ms search on 25k-note vaults.
  Performance claims are evaluated at ≥25k notes only; small-vault numbers are
  not evidence.
- **Two-tier boot:** warm boot hydrates the disposable redb `VaultDb` cache and
  serves the pre-encoded tree while background work installs search and runs an
  mtime sync; cold boot walks the vault and runs fused indexing. The UI gates
  "settled" on `vault://indexing-complete`, not tree availability.
- **Rust owns compute and persistence:** parsing/indexing, Tantivy search,
  DQL/Bases/task queries, graph layout (native graph session, ADR-0148), and
  write-lane CAS/persistence run in Rust; the renderer pulls and virtualizes.
- **Pull-on-visible data flow:** hidden/collapsed views issue no reads; visible
  views pull through existing hooks/actions and targeted hub invalidation
  (`ARCHITECTURE.md` §3). No mirror stores or eager caches.
- **Imperative workspace + lazy leaves:** the workspace tree owns DOM geometry
  and leaf moves without React remounts; heavy leaf runtimes stay out of the
  entry chunk (lint `no-heavy-vendor-in-shell` + Vite entry-preload gate).
- **Measured editor/UI work:** CodeMirror lives in one persistent view;
  virtualize long lists; keep keystroke paths free of React re-renders and
  synchronous disk/index waits.

## Where to measure

Use the agent tool layer and packaged benchmark harness (`bun run agent:doctor`,
`bun run bench:doctor`, `bun run bench:prod`, or targeted project test/bench
entries) rather than ad-hoc scripts in the repo. Scratch probes belong in the
agent scratch store (`AGENTS.md` §7); durable proof becomes an agent tool or
committed benchmark output.
