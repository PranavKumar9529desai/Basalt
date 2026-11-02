# ADR-045: Unified Frontend Benchmark Architecture — Declarative Specs on a Restoration Kernel

**Decision (TL;DR):** Every measurable leaf surface (search modal, graph view, canvas, drawing, editor typing) ships a declarative `SurfaceSpec` — contributors describe _what_ to measure (`tiers` of fixtures, ordered `phases` incl. one mount phase, `mount`/`unmount` seams) — while a single kernel (`packages/benchmarks`) owns _how_: rep/warmup pacing, paint-frame gating, per-phase stats (commit/mean/p50/p95/max), error containment, and kind-derived restoration staircases (unmount leaf → delete fixture file → close tab). Surfaces register entries through one app-layer registry; `dev:bench:<id>` / `dev:bench:all` palette commands (DEV / `VITE_BENCH=1` gated) run them against the live app and write Markdown reports to `/tmp/basalt-reports/`.

**Status:** Accepted (2026-09-15)
**Date:** 2026-09-15
**Extends:** ADR-010 (Criterion infra for Rust), ADR-012 (metric gating), ADR-013 (desktop-tier perf budget), ADR-031 (file decomposition), ADR-044 (leaf-kind resolution — bench fixtures open via the same resolution the user's opens route through)
**Supersedes:** the editor-only `formatBenchmarkReport` spread and the per-surface ad-hoc runners (search `runner.ts`, graph's manual "can it boot" checks)
**Sources:** Google Chrome DevTools performance recipes (paint-gated measurement), React Compiler / concurrent-rendering measurement practice (flushSync + rAF), Obsidian perf threads (25k-vault feel). Internal audit: `apps/desktop/src/renderer/shared/commands/devBenchmarks.ts`, pre-existing `packages/benchmarks` prototype.

---

## 1. Context & Motivation

Basalt's performance bar is "Obsidian, then beat it" at **super-large vault scale (≥25k notes; AGENTS.md §6)**. ADR-010 built Criterion for Rust crates; ADR-012/020 gated editor typing latency. But every _frontend leaf surface_ — each one a first-class citizen of the workbench — had no unified measurement story:

1. **Six ad-hoc measurement paths.** Editor typing had a package-owned benchmark suite; search had a bespoke `runner.ts`; graph, canvas, and drawing had _nothing_ — the "almost non-usable at 25k" graph report was a human impression, not a number.
2. **No common vocabulary.** "Tier", "warmup", "rep", "phase", "paint" meant different things in each runner; statistics came in different row shapes, so nothing compared across surfaces.
3. **No shared restoration contract.** Each runner leaked state differently — graph leaves kept workers and persisted cameras alive; canvas/drawing left fixture files behind; a throw mid-run poisoned later runs.
4. **DEV-gating was ad hoc.** Bench code had to stay out of plain prod bundles (`if (import.meta.env.DEV || __VITE_BENCH__)`), but nothing enforced the tree-shake boundary.

The graph at 25k — the single highest-impact unmeasured surface — is why this ADR exists.

### 1.1 Design options considered

| Option                                           | Shape                                                                                                                | Verdict                                                                                                                   |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **(a) Declarative spec on a kernel (chosen)**    | Contributor writes `SurfaceSpec { mount, unmount, tiers, phases, reps }`; kernel owns pacing, gating, stats, cleanup | ✅ One contract to learn; the kernel is unit-testable against fakes; contributors describe intent, not timing bookkeeping |
| (b) Fully imperative per-surface runner          | Each surface hand-rolls warmup/rep/stats/paint-gating                                                                | ❌ Sixth copy of the same bookkeeping; drift guaranteed                                                                   |
| (c) Pure web-standard harness (web-vitals-style) | Zero Tauri knowledge in the harness                                                                                  | ❌ Can't open tabs/panels, write fixtures, or reset graph workspace state — the app-layer lease is the point              |
| (d) Rust-side benchmark commands                 | Measure rendering from outside the process                                                                           | ❌ Can't see React commits or dispatches; the surfaces are FE-owned                                                       |

### 1.2 The one contract

```ts
interface SurfaceSpec<Leaf, Fixture> {
  mount(h: MountHook, fixture: Fixture): Promise<Leaf>; // resolve ONLY when interactive
  unmount(leaf: Leaf): void | Promise<void>; // leaf-scoped teardown
  tiers: TierDef<Fixture>[]; // fixture builders, one run each
  phases: PhaseDef[]; // [mount, ...interactions]
  reps?: number; // default 3 (warmup 1)
}
```

Phases are `{ id, run(ctx), note? }` (sync → commit+paint stats; async → paint-only rows once the promise resolves _after_ the effect's visible frame) plus the single required mount phase. Four kinds drive restoration: `modal` (no platform cleanup), `view` (close tab), `note` (delete fixture file + close tab), `direct` (run a function, no leaf).

## 2. Surface drivers

| Entry       | Kind  | Measures (on the 25k vault unless noted)                                                                                                                                        |
| ----------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search`    | modal | open-cold, install results, nav-same/cross-file, keystroke                                                                                                                      |
| `note-open` | note  | cold open per tier — fixture file materialized once per tier, outside the timed window                                                                                          |
| `graph`     | view  | open-cold (worker boot + snapshot + first painted frame), pan, zoom, drag (GPU pick + worker pin round-trip), layout-settle (alpha ≤ 0.03) — **real vault, no synthetic graph** |
| `canvas`    | note  | open-cold, install (addNodes + save-now), drag (snap scan), pan/zoom — 200/2000-card JSON Canvas fixtures                                                                       |
| `drawing`   | note  | open-cold, install (updateScene), pan, zoom — 200/2000-element `.excalidraw` fixtures                                                                                           |

Graph uses the live vault as its only tier — a synthetic 25k graph would measure the wrong raw material (the real snapshot decode + rebuild path is the reported pain). Canvas/drawing scale to 2000 cards/elements, the pathological real-world ceiling for those file types.

Editor typing is deliberately NOT a kernel entry. It needs the per-keystroke extension-isolation variant (`dev:editor-benchmark-isolation`) and a keystroke loop that anchors on rendered lines, neither of which the `step`/`tier` shape expresses. It stays a package-owned bench (`packages/editor/src/perf/benchmark.ts`, `dev:editor-benchmark`). An earlier duplicate kernel entry was removed: it called the same function with the same defaults under a second palette name, so the two wrote different report files for the same measurement and neither could be told apart in the palette.

## 3. Kernel mechanics (the "how")

- **Paint-gated measurement:** `step(fn)` = flushSync commit → rAF (paint); `stepAsync(fn)` = dispatch → await the post-frame promise → frame guard. The mount phase measures `mount()-resolve → next paint`; interaction phases measure to the same paint boundary.
- **Reps + parity:** warmup 1 rep + `reps` measured reps; `ctx.i` ranges `[0..warmup+reps)` so contributors can cycle deterministic input (keystroke prefix, hover target) across reps.
- **Per-phase stats:** commit time (sync), mean/p50/p95/max over reps; the summary verdict flags `⚠ over budget` when the worst p95 exceeds the **16.67 ms frame budget** (ADR-013).
- **Error containment:** a throwing phase produces an ERROR row (zero stats) and fail-fasts the remaining phases and tiers for that run — one bad rep never poisons `dev:bench:all`.
- **Restoration staircase:** per tier, `finally`: `unmount(leaf)` → `deleteFixtureTab` (each opened path) → `closeTab` (each opened tabId); every step guarded, failures collected into notes and never allowed to mask the timing rows. This is what makes dev-loop benches trustworthy after failures.

## 4. DEV-tree-shake boundary

`packages/benchmarks` is a pure package (no Tauri, no Zustand — matching the `ui/` rule). The app layer owns the only Tauri-touching seam: `benchServices` (`shared/benchmarks/services.ts` — fixture create/save, tab open/close). Registrations use lazy `load()` dynamic imports so spec bodies never enter plain prod bundles; command registration is wrapped in `if (import.meta.env.DEV || __VITE_BENCH__)` (existing `devBenchmarks.ts` gate). `VITE_BENCH=1` builds a prod-minified bin where benchmark code is tree-shaken in — the numbers that matter at 25k.

## 5. Consequences

- **Good:** one vocabulary across surfaces; kernel unit-tested (23 tests: warmup pacing, staircase-on-throw, fail-fast, error rows, parity determinism, skip short-circuit); new surfaces are ~1 file + 1 registration line; the 25k graph/canvas/drawing numbers finally exist as artifacts (`/tmp/basalt-reports/bench-*.md`).
- **Cost:** graph mount reps re-boot the worker per rep (StrictMode double-mount inflates dev numbers — the `VITE_BENCH=1` bin is the representative one); canvas/drawing structural commits write the temp fixture (the honest save cost, measured deliberately, file deleted per tier).
- **Accepted trade-off:** search's mount phase is paint-only (no commit time) — A3's decision, modal open is a paint problem.
- **Not built (YAGNI):** a pluggable kind registry (four fixed kinds = a switch); `skip()` latches for vault-less environments (no module-level vault-path accessor exists; the kernel's ERROR rows contain the failure cleanly).

## 6. Verification

- Package suite: `packages/benchmarks` — 23 tests (kernel semantics).
- App suite: 509 passing; `bun run lint` + `tsc --noEmit` clean.
- Live: `dev:bench:all` on the 25k vault writes per-surface + summary reports; the graph layout-settle and open-cold rows are the baseline (see `docs/performance-baseline.md`).
