# Testing

> Extracted from CONVENTIONS.md §11–14 (2026-09-14).

Vitest (jsdom) for JavaScript/TypeScript, `cargo test` for Rust. Suites are
registered as root Vitest projects; which branch runs them is stated once in
§14.0.

### 14.0 Verification branches

Agent changes and serial verification are two branches of one rule. **Agent
changes** run the bounded verification set: lint, the desktop typecheck, and
explicit targeted test files. **CI and the orchestrator** own the one
authoritative full suite, run serially — CI on each change so a test outside
`apps/desktop` can never go green on main unseen, the orchestrator exactly once
after merges settle.

| Branch | Owner | Commands |
| --- | --- | --- |
| Bounded — named files | agent changes | `bun run lint`, `cd apps/desktop && bun run typecheck`, `bun run test:bounded -- <paths>` |
| Bounded — impacted suites | pre-push hook | `bun run test:affected` |
| Bounded — one area | local verification | `bun run test:project -- <area>` |
| Full suite (CI-owned, serial) | CI, then the orchestrator | `bun run test` in CI; `bun run test:full --opt-in` (or `BASALT_FULL_SUITE_OPT_IN=1`) for the orchestrator's one run |
| Full suite (release gate, local) | release branch only | `bun run verify:release` — lint, desktop typecheck, then `bun test-command.ts full --opt-in` |

`bun run verify:release` (the release-only `--opt-in` gate) is the one explicit
exception for agents: run it locally before pushing a release branch or tag,
so a failing full suite is found on the laptop instead of in CI. It is not part of ordinary agent changes
or the pre-push hook, which stay bounded. Flaky failures found here are a
release blocker until the underlying test is made deterministic — never fix
them by deleting cases or relaxing assertions.

`bun run test:bounded -- <paths>` runs exactly the named files,
`bun run test:project -- <area>` runs one registered area, and
`bun run test:affected` runs the impacted suites for the pushed range
(impact semantics below). Outside CI the full form requires the explicit
`--opt-in` (or `BASALT_FULL_SUITE_OPT_IN=1`) naming the orchestrator's one
serial run. 🚫 Parallel implementers never start the full suite, heavy
builds or Rust checks; those stay with CI and the orchestrator's serial pass.

**Affected form — impact selection.** Command names and forms are
unchanged; only what `bun run test:affected` selects behind its interface
changed — it no longer runs only suites whose own path changed. For an
existing range it diffs `remote..local`; for a new branch (all-zero
remote sha) it diffs `merge-base(feat/test-infra-programme, local)..local`
instead of the whole tree. Renames and copies resolve to the new path;
deletions stay tagged as deleted. Selection is a pure, deterministic
function of the changed-path set (repo-relative, forward slashes) plus
the import graph and crate graph: output is sorted and deduplicated.

- **TypeScript:** a changed suite selects itself; a changed source
  selects its colocated suites (same directory, same stem or
  `stem.<suffix>`) and every suite whose import graph transitively
  reaches it, so a shared helper expands to its importing suites. A
  changed test setup file (a `setup.*` file under a `test`/`tests`/
  `_helpers` directory) selects its project's suites. A changed
  fixture/corpus path selects every suite whose content references that
  fixture path or its fixture directory (the real-tree adapter records
  such references while reading suites, the same pass that builds the
  import graph).
- **Rust:** a changed `.rs`/`Cargo.toml` maps to its owning crate
  (longest crate-directory prefix in the workspace) plus that crate's
  direct dependents, and the selected crates run scoped as
  `cargo test -p <crate>` under the affected form's bounded limits and
  timeout. A changed fixture under a crate's `tests/` directory likewise
  selects its owning crate. A Rust path with no owning crate is unmapped
  (below). **Hook split:** the pre-push hook passes `BASALT_DEFER_RUST=1`
  (or `--defer-rust`), so the hook never runs cargo — it records the
  deferred crates and the exact scoped `cargo test -p ...` command in
  the selection summary instead. A direct `bun run test:affected`
  outside the hook still runs the scoped Rust crates.
- **Deletes:** a deleted suite never selects itself; a deleted source
  still maps to its surviving impacted suites.

Zero impact is split in two, and the two never look alike:

1. **`UNMAPPED_SOURCE_FILE` — failure.** A changed plain module source
   that reaches no suite (or a Rust path with no owning crate) fails
   selection (exit 2), naming the unmapped path(s); no tests run. Exit 0
   therefore never means "a module source change verified nothing".
   Declarations (`.d.ts`), generated files (`*.gen.*`, `*.generated.*`,
   `generated/**`) and entrypoints (`main.*`, `src/main/index.*`,
   `src/preload/index.*`, route `index.*`/`__root.*`) reaching no suite
   are **non-fatal**: they are recorded as `nonFatalSourceFiles` in the
   selection summary and never block a push. (A generated file a suite
   does reach still selects that suite.)
2. **`NO_IMPACTED_SUITES` — explicit success.** Nothing is unmapped
   but nothing is selected either (docs/config-only, a deleted suite
   only, an empty range, or only non-fatal sources): the run exits 0
   with this diagnostic, visibly distinct from a passing test run, and
   runs nothing. Fixture/corpus changes are not docs/config-only: they
   select their consuming suites as above.

Non-source, non-suite, non-Rust paths (docs, config) contribute no
suites and are not unmapped. Malformed push input (including no
merge-base for a new branch) is `SELECTION_FAILED`: exit 2, no throw.
Every affected run persists a `selection` section in
`.basalt/test-command/durations.json` — `changedPathCount`,
`selectedSuiteCounts` per ecosystem (`typescript`, `rust`), every
diagnostic that fired, `nonFatalSourceFiles` when any were noted, and,
under Rust deferral, `deferredRustCrates` plus the exact
`deferredRustCommand` — and prints one
`impact <changed> -> <suites>` line per mapping (`-> rust:<crates>`
for Rust) so an unexpected selection can be explained without reading
the selector.

Selection latency, measured during this programme on the reference tree
(2026-12-09): 921ms cold full-tree and 113ms warm [measured]. Recorded
as a dated documentation note only — never a test assertion (§14.3).

### 14.1 Placement

| Surface                | Where tests live                                             | Convention                                                            |
| ---------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------- |
| `apps/desktop/` features | Colocated `*.test.ts(x)` next to the module                  | Prefer pure/domain/state tests; avoid React DOM tests by default      |
| `packages/editor/`     | Centralized `tests/` dirs with `_helpers/`                   | Retain CodeMirror config, extension, and editor-architecture coverage |
| `packages/ui/`         | Colocated `*.test.ts` next to the module                     | Prefer pure helper tests; avoid component-render tests by default     |
| Rust domain crates     | `#[cfg(test)]` inline modules; integration tests in `tests/` | standard cargo layout                                                 |

### 14.2 Shared helpers

- A helper used by 2+ test files in one package → `tests/_helpers/` (editor)
  or a `testUtils.ts` beside the colocated tests (app features). Never inline
  re-implement a helper that already exists (`makeCollector`,
  `testMarkdownFixture`, `makeContext`).
- A helper needed by 2+ packages → export it from the owning package's
  test-utils entry (`@workspace/editor/test-utils`), not a private copy.
- Diagnostic helpers that print trees/decorations for bug hunts
  (`dump-tree.ts`, the browser repro harness) are deliberate debugging tools;
  they are exempt from the "no unwired exports" rule (§6) and MUST NOT be
  deleted as dead code.

### 14.3 What tests may assert

- **Behavior, boundaries, invariants, transitions, precedence, real errors.**
  Never implementation (`vi.fn()` wiring, field copies, source text).
- 🚫 **No timing assertions** (`performance.now()` deltas, `elapsed < 50`).
  They flake under CI contention. If a code path must be fast, prove it with
  the benchmark harness (`perf/benchmark.ts`, `dev:editor-benchmark`), never
  in a unit test.
- 🚫 **No benchmarks as tests.** A test that runs a workload and asserts
  "it finished / numbers are positive" is noise: it neither gates performance
  nor verifies behavior. Real gates live in the benchmark harness.
- 🚫 **No `console.log` in tests** — the output is CI noise and hides real
  failures. Assert, don't print.

### 14.4 Custom assertions

Extend vitest with `expect.extend` custom matchers so assertions compose with
the runner (`expect(report).toHaveLineClass(...)`). Do not hand-roll a
chainable assertion DSL (`assertDecorations(x).toHave...()`) — it bypasses
vitest's reporting and cannot be prefixed with `not`/`resolves`.

### 14.5 CI

- Frontend: CI owns the one serial full suite; see §14.0 for the command.
- Rust: `cargo test --workspace` + clippy (`-D warnings`).
- Never weaken CI to ship a failing suite — fix the test, not the gate.

### 14.6 React UI test scope

React/Vite DOM tests are not the default correctness check for presentation code. Their setup and flake cost outweighs assertions about static markup, classes, styling, prop forwarding, or mock-hook wiring. Verify visual changes by running the actual surface.

Keep automated tests for the custom editor core: CodeMirror configuration, extensions, transactions, and editor-controller behavior such as preserving the selection through edits. Keep domain/state behavior tests as well; a test is not a UI test merely because it uses `renderHook`. Prefer moving logic to pure modules or stores when React is only test scaffolding.

Add a non-editor React DOM test only for a reproduced, user-visible behavior that cannot be covered at a domain/editor seam and is explicitly required. Assert the behavior, not component structure or callback wiring.

For inventories of 20 or more test files, use the `jevify` bulk-judgment workflow with a frozen rubric to flag editor-core tests, non-UI logic tests, non-editor React UI candidates, and mixed cases. Treat results as triage, not a delete list: read each flagged/truncated file, preserve domain behavior coverage, and remove only low-signal UI assertions. `scripts/checks/check-test-scope.mjs` (run by `bun run lint`) enforces the growing side of this rule mechanically: the current DOM-rendering and wiring-majority test populations are a shrink-only ledger (`scripts/checks/test-scope.allow/`, one JSON entry per ledgered test file) — a new `@testing-library/react` importer or a new wiring-majority file fails lint, and converting or deleting a ledgered file fails until the ledger is tightened with `--update`.

### 14.7 Termination-proof tests for incremental wrappers

When a change wraps a third-party incremental API (CodeMirror's `PartialParse`
and its parse scheduler, for example), prove termination at the delegate seam
instead of relying on a green suite or a benchmark number:

- Drive the real host loop through `observeWrapperTermination` in
  [`packages/editor/tests/_helpers/termination-probe.ts`](../../packages/editor/tests/_helpers/termination-probe.ts).
  The fake delegate counts `advance()` and `stopAt()` calls; the host budget is
  a round count, not elapsed time.
- Assert the host's completion signal and a bounded call count with
  `expect(observation).toReachCompletionWithin(n)`. A failure names the signal
  that was not reached, so a spin cannot be read as a pass.
- Assert the `stopAt` positions placed on the delegate, and that a caller
  re-parse or viewport-growth signal resumes progress past the frontier.
- Include a negative control: a deliberately spinning wrapper that fails the
  matcher with the unsatisfied signal in its diagnostic.
- Worked example:
  [`packages/editor/tests/syntax/windowed-parser-termination.test.ts`](../../packages/editor/tests/syntax/windowed-parser-termination.test.ts),
  following the real-view assertions in `parse-readiness.test.ts` and
  `decoration-cache.test.ts` (external signals only; no clock, no wiring).

This is testing guidance. The four review-time performance rules, including
the termination-proof rule, live in [review-standards.md](./review-standards.md)
Rule 3; they are not restated here.

## Benchmark model (ADR-045)

**benchmark entry**: A measurable leaf surface registered for the bench
kernel (`registerBenchmark` in `shared/benchmarks/registrations.ts`); one
`dev:bench:<id>` command each.

**surface**: A leaf surface the kernel measures; `SurfaceKind` =
`modal | view | note | direct`.

**spec**: A surface's declarative definition (`SurfaceSpec`:
`mount`/`unmount` seams, `tiers`, `phases`, `reps`). Feature-owned, in
`<feature>/lib/benchmark.ts`.

**driver**: The kernel's execution of one entry — rep pacing, paint gating,
stats, kind-derived restoration staircase (`runSurface`).

**kind**: The restoration class: `modal` (no platform cleanup), `view`
(close tab), `note` (delete fixture + close tab), `direct` (run a function).

**tier**: One fixture scale a surface runs, exactly one run per tier.

**fixture**: The tier's input — the real vault (graph), a JSON Canvas /
`.excalidraw` doc (canvas/drawing), a synthetic result set (search).

**phase**: One measured step of a spec: the mount phase (open the leaf,
resolve when interactive) then interaction phases (`{ id, run(ctx), note }`).

**rep**: One measured iteration of a phase; the kernel runs warmup (1) then
`reps` (default 3); `ctx.i` ranges across both for deterministic input parity.

**step**: The kernel's measured unit — `step(fn)` (flushSync commit + paint)
or `stepAsync(fn)` (dispatch → post-frame promise → frame guard). Sync rows
carry commit + paint stats; async rows are paint-only.

**stat row**: Per-phase numbers (`StatRow`: n, commitP50/mean/p50/p95/max);
the summary verdict flags `⚠ over budget` when worst p95 > 16.67 ms.

**benchServices**: The only host-touching seam in the framework
(`shared/benchmarks/services.ts`); kernel + specs stay pure.

**point row**: A `StatRow` with `kind: "point"` — one deliberate single sample
(boot TTI, convergence settle) judged directly at `n = 1`. It is not a
low-confidence percentile and is excluded from verdict pooling and bottleneck
ranking; see the glossary.

### Benchmark verification workflow

Behavioral proof for benchmark work is a live run, never a green typecheck.
Run the gates in this order after a change to the framework, a spec, or the
desktop wiring:

1. `bun run lint`, `cd apps/desktop && bun run typecheck`, `bun run test`,
   `bun run lint:rust` — static, unit and Rust checks. Timing assertions stay
   out of unit tests (§14.3); these gates prove structure, not speed.
2. `bun run build:debug:quick:bench` — debug addon + `VITE_BENCH=1` renderer
   bundle + Electron host. Plain dev builds are inflated by Vite HMR,
   unminified React and StrictMode double-mounts; the bench-enabled bundle is
   the representative one. `bun run lint` also runs `scripts/agent/check-docs.ts`
   (`check:agent-docs`), so a new agent probe must be documented there too.
3. Launch an isolated app instance against a **populated** vault (linked notes,
   tags, callouts, enough documents for search/graph/note-open) with CDP and a
   V8 GC flag, then run `dev:bench:all`. The reproducible driver is
   `scripts/bench/memory-attribution.ts`, e.g.
   `bun scripts/bench/memory-attribution.ts --vault <vault> --label <label> --binary node_modules/.bin/electron --arg apps/desktop --arg --no-sandbox --arg --remote-debugging-port=9222 --curve --bench all --gc --wait-log '<index marker>'`.
   It gives each run its own XDG data/cache/config roots and calls
   `window.runBench("all")`, which executes `dev:bench:all` and waits for a
   fresh `benchmarks-summary.md`; without `VITE_BENCH=1` it fails loudly.
   `--curve` samples the whole process tree before, during and after the run;
   `--gc` adds `--js-flags=--expose-gc` so renderer quiescence can reclaim heap.
   For the `editor-isolation` surface, use the [one-command canonical run](../benchmarks/editor-isolation-run.md)
   instead of copying the harness to change its watched report file.
4. Read the reports in `/tmp/basalt-reports/`: `benchmarks-summary.md`,
   `benchmarks-latest.json`, one `bench-<id>.md` per surface, unified
   `bench-editor-*.md` reports and the `*-trace.md` companions. A run is clean
   only when every surface has rows, none are `FAILED` or `CONTAMINATED`, and
   the post-bench RSS/JS-heap curve returns toward the idle baseline with no
   leaked fixture tabs or mounted editors (`page.tabs`/`page.editors` in
   `result.json`). Archived baselines live in
   [`docs/benchmarks/`](../benchmarks/README.md); set
   `TMPDIR="$PWD/target/bench-reports"` for a repo-local live directory
   instead of `/tmp`.

### Failure taxonomy

- **`FAILED` row** — a phase threw, a `withTimeout` watchdog fired, a spec
  failed validation, or an entry produced no result. The row carries zero
  stats and the exact error message; remaining phases and tiers fail-fast for
  that run, but `dev:bench:all` continues to the next entry. A missing entry
  is added as a synthetic FAILED section, never reported as a pass. Fix the
  surface or harness before recording any numbers.
- **`CONTAMINATED`** — frame cadence stayed above 40 ms through the untimed
  stabilization gate. The row/section says the numbers measure the host, not
  the app; such rows are excluded from verdicts and bottleneck ranking. A
  transient stall that clears during the gate is a *stabilization* note, not
  contamination. Back-to-back transitions must not cascade contamination into
  later surfaces — isolate the window and re-run if they do.
- **Missing telemetry** — a diagnostic note, not a silent blank. A failed
  cadence probe reports "contamination checks skipped"; teardown errors
  (`quiesce`, entry hooks, trace reset) collect into notes; an entry that never
  wrote its report gets a FAILED diagnostic. A trace window with no LoAF
  samples reports the absence explicitly instead of inventing attribution.
- **Low confidence (`n < 3`)** — p95 is just the max; the summary lists these
  rows separately and excludes them from verdicts. Intentional `point` rows are
  exempt.

### Diagnosing real regressions

`benchmarks-summary.md` leads with **Top Bottlenecks**, ranked by severity
(`p95 / budget`) with the raw p95, commitP50, a signed Δ against the previous
`benchmarks-latest.json`, and a **LoAF attribution** column (script / style +
layout / paint, plus the ranked culprit). Long Animation Frame entries (with
a `longtask` fallback) are folded into the measured row's tier and phase, so a
slow interaction can be attributed to a specific script or layout burst rather
than guessed from a p95 alone. `*-trace.md` companions add the Rust/IPC/OS
timeline for cold opens; `bench-editor-*.md` carry the deep editor detail
(`docBytesPerKey`, widget reuse, requestMeasure counts). Cross-check the
ranking against a fresh snapshot before calling a number a regression: the Δ
column isolates a real change from a noisy absolute value, and a contaminated
or point row is never a bottleneck finding.

