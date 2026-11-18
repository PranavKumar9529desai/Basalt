# Testing

> Extracted from CONVENTIONS.md §11–14 (2026-09-14).

Vitest (jsdom) for JavaScript/TypeScript, `cargo test` for Rust. Every suite
runs from the repo root in one command (`bun run test` → root
`vitest.config.ts` with one project per package); CI runs the same command, so
a test outside `apps/desktop` can never go green on main unseen.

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

- Frontend: root `bun run test` (all projects).
- Rust: `cargo test --workspace` + clippy (`-D warnings`).
- Never weaken CI to ship a failing suite — fix the test, not the gate.

### 14.6 React UI test scope

React/Vite DOM tests are not the default correctness check for presentation code. Their setup and flake cost outweighs assertions about static markup, classes, styling, prop forwarding, or mock-hook wiring. Verify visual changes by running the actual surface.

Keep automated tests for the custom editor core: CodeMirror configuration, extensions, transactions, and editor-controller behavior such as preserving the selection through edits. Keep domain/state behavior tests as well; a test is not a UI test merely because it uses `renderHook`. Prefer moving logic to pure modules or stores when React is only test scaffolding.

Add a non-editor React DOM test only for a reproduced, user-visible behavior that cannot be covered at a domain/editor seam and is explicitly required. Assert the behavior, not component structure or callback wiring.

For inventories of 20 or more test files, use the `jevify` bulk-judgment workflow with a frozen rubric to flag editor-core tests, non-UI logic tests, non-editor React UI candidates, and mixed cases. Treat results as triage, not a delete list: read each flagged/truncated file, preserve domain behavior coverage, and remove only low-signal UI assertions.
