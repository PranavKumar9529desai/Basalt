# @workspace/benchmarks — Frontend benchmark framework

The shared, dependency-free[^1] benchmark framework behind every measurable
leaf **surface** (search modal, graph, canvas, drawing, editor typing).
Contributors write one declarative **spec**; a single restoration **driver**
(kernel) owns rep pacing, paint-gating, statistics, and cleanup — none of the
timing bookkeeping is visible to the surface author[^2]. Pure browser code, no
host runtime, no business state: features may import this package freely (the
four-layer rule forbids features importing `shared/`, so the shared harness
lives here instead).

## The one contract

A surface contributor writes exactly one thing — a `SurfaceSpec`:

```ts
interface SurfaceSpec<Leaf, Fixture> {
  mount(h: MountHook, fixture: Fixture): Promise<Leaf>; // resolve only when interactive
  unmount(leaf: Leaf): void | Promise<void>; // leaf-scoped teardown
  tiers: TierDef<Fixture>[]; // one run per tier
  phases: PhaseDef<Leaf, Fixture>[]; // [mount, ...interactions]
  reps?: number; // see "rep" below
}
```

Spec anatomy, bottom-up:

- **tier** (`{ id, build(): Fixture }`) — one fixture scale (`"5k"`, `"25k"`,
  `"100KB"`, `"vault"`, `"2000 cards"`). `build()` must be **pure** (no hook)
  deterministic synthetic data; ids unique per spec.
- **fixture** — what a tier builds; handed to `mount` and every phase `ctx`.
- **phase** — one measured step of the spec:
  - **mount phase** (`{ kind: "mount", id, note?, reps? }`) — MUST be first.
    The kernel remounts per **rep**: `unmount → settle → TIMED mount ·
(resolve-when-interactive) → first painted frame`, so worker boot / file
    load / first paint land inside the measured window. After the last rep the
    leaf stays mounted for the interaction phases.
  - **interaction phase** (`{ id, run(ctx), note?, reps?, reset?, settleMs? }`)
    — one measured interaction. A sync `run` (`void`) is timed with `step()`
    → commit+paint **stat row**; an async `run` (`Promise<void>`) with
    `stepAsync()` → paint-only row. CONTRACT: an async promise MUST resolve
    after the frame showing the interaction's effect (graph: scene painted,
    not worker ack), or the measurement lies.
    - **`reset?(ctx)`** — restore the leaf to its post-mount baseline before
      EVERY measured rep (the kernel settles before AND after; never timed).
      Required for any phase whose `run` mutates the leaf — otherwise reps
      accumulate (canvas install grew 200→5200 nodes across one phase and
      stale state reads collided on node ids).
    - **`settleMs?`** — real-world gap BETWEEN reps (human typing cadence,
      debounce windows, async preview loads). Never timed.
- **rep** — one measured iteration; per phase the kernel runs 6 warmup reps
  then 20 measured ones (run option overridable; a per-phase `reps` overrides
  both). `ctx.i` ranges `[0, warmup + reps)` so drivers cycle deterministic
  input on parity.
- **stat row** — per-phase statistics: `n`, `commitP50`, `mean`, `p50`, `p95`,
  `max`. p95 of `paint` is the number to watch against the 16.67 ms frame
  budget; `commit` attributes cost to React itself vs the effects it
  schedules[^3].
- **kind** — the surface's restoration class (the only axis that genuinely
  varies across surfaces): `"modal"` (no platform cleanup), `"view"` (close
  tab), `"note"` (delete fixture file + close tab), `"direct"` (run a
  function, no leaf).

`DirectSpec` is the procedural escape hatch for benches that don't drive a
leaf (the editor typing bench): `{ kind: "direct", run(): Promise<{ rows;
notes? }> }` — the driver owns timing; the framework owns folding/reporting.

## Exports (from `src/index.ts`)

**kernel** — `runSurface(entry: BenchmarkEntry, services: BenchServices,
opts?: RunOptions): Promise<SurfaceRun>` is the sole handoff; also
`validateSpec(spec)` (full spec validation before any side effect) and
`stepAsync(fn)` (async-interaction timing: dispatch → await effect promise →
painted frame).

**harness** — timing + stats primitives: `step(fn)` (flushSync commit +
painted frame), `frame()`, `settle()`, `collectStats(commits, paints)`;
types `StatRow`, `StepResult`.

**format** — uniform markdown reports so `dev:bench:all` can fold them into
one summary: `formatBenchmarkReport(name, rows, notes?)` (one driver's
`bench-<id>.md`) and `formatBenchmarkSummary(sections)` (combined report with
a worst-p95 verdict per surface, flagging `⚠ over budget` past 16.67 ms);
type `BenchmarkSection`.

**registry** — lazy **benchmark entry** registration (ADR-011 pattern):
`registerBenchmark(entry)` (throws on duplicate ids), `getBenchmarks()`.

**spec types** — `SurfaceSpec`, `SurfaceKind`, `TierDef`, `PhaseDef`,
`InteractionPhase`, `MountPhase`, `MountHook`, `BenchServices`, `PhaseCtx`,
`DirectSpec`, `BenchmarkEntry`, `RunOptions`, `SurfaceRun`, and the
`isMountPhase()` guard.

`MountHook` is the platform-verb seam (`openFixtureTab`, `openViewTab`,
`closeTab`, tier-lifetime `writeFixtureFile`); `BenchServices` adds
`deleteFixtureTab`. Implemented once in the app layer, faked in headless
tests; the kernel wraps the hook to track every resource a tier opens.

`BenchmarkEntry` is a static registration stub (`{ id, name, kind, load,
skip? }`): `load()` dynamically imports the heavy spec, so feature code never
enters plain prod bundles; `skip?()` is an app-layer env predicate evaluated
before `load` — a string skips the run and becomes a visible `skipped:`
note.

## Kernel behavior — the restoration staircase

Every run, every tier[^2]:

```
skip → load → validate → run (latch: exactly one run at a time)
  interaction phases: per rep { settleMs gap → reset (if declared) →
    settle → TIMED run → frame } — warmup reps then TIMED reps (sync `step`
    commit+paint; async `stepAsync` paint-only)
                → closeTab(each opened tab) — guarded; errors accumulate
                to notes, never mask the measurement
```

Every resource a mount opens is tracked by the wrapped `MountHook`, so a
throwing phase cannot strand a fixture tab or a vault file. Error
containment: a throwing phase or tier produces an ERROR row (zero stats) and
fail-fasts the remaining phases AND tiers — one bad rep never poisons
`dev:bench:all`. Mount-phase reps are truly cold: each rep's fixture is
deleted before the next mount (only the last rep's leaf survives for the
interaction phases). Validate-once: duplicate/empty tier or phase ids, an
interaction before the mount phase, or `reps < 1` all throw before any side
effect — covered by the package's unit tests against pure fakes.

## Integration

- **Entries** — `apps/desktop/src/renderer/shared/benchmarks/registrations.ts`: one
  `registerBenchmark` per surface — `search` (modal), `note-open` (note),
  `graph` (view), `canvas` (note), `drawing` (note). Each `load()`
  dynamically imports the feature's spec. Graph has no synthetic fixture: it
  measures the live vault, one tier, no `skip()` latch. Editor typing is NOT
  here — it is a package-owned bench (`dev:editor-benchmark`), which also
  covers the extension-isolation variant the kernel has no entry for.
- **Services** — `apps/desktop/src/renderer/shared/benchmarks/services.ts` provides
  `benchServices`, the only host-touching seam (fixture create/save via
  vault IPC, tab open/close via `useTabsStore`, view routing via
  `routeEntry`).
- **Commands** — `dev:bench:<id>` per entry + `dev:bench:all` palette
  commands (`packages/commands`), registered under
  `if (import.meta.env.DEV || __VITE_BENCH__)`. Reports land in
  `/tmp/basalt-reports/bench-<id>.md` and `benchmarks-summary.md` (written
  via the `write_dev_report` Rust command).
- **`VITE_BENCH=1`** — a prod-minified bin with benchmark code tree-shaken
  IN. Dev numbers are inflated (Vite HMR, unminified React, StrictMode
  double-mounts re-booting workers on cold-open), so this bin is the
  representative pass for the **25k-vault perf gate** — the super-large-vault
  (>25k notes) budget that every surface must clear[^3][^2]; the green
  baseline is tracked in `docs/performance-baseline.md`.

## Gotchas

- Async interaction phases carry no `commitP50` — their rows are paint-only.
- Mount `open-cold` is paint-only too (modal open is a paint problem, not a
  commit problem)[^2].
- `reps` precedence: per-phase `reps` → run option → spec-level `reps` → 20. Warmup defaults to 6 and is never measured.
- Per-rep platform cleanup is the kernel's, not the driver's — a driver must
  never delete its own fixtures (the mount phase deletes between reps to
  guarantee a genuine cold open).
- Never time your own resets: the kernel moves `reset` + the settle gaps
  OUTSIDE the measured window; put only the interaction dispatch in `run`.
- A phase whose `run` mutates the leaf and declares no `reset` will fold
  heterogeneous samples into one row — the kernel cannot detect it for you.

[^1]:
    No workspace dependencies; only `react`/`react-dom` as peers
    (`flushSync` for commit timing).

[^2]:
    ADR-045 — Unified Frontend Benchmark Architecture
    (`../../docs/adr/performance/045-benchmark-framework.md`), extends ADR-010
    (`../../docs/adr/boot-vault/010-benchmark-infrastructure.md`).

[^3]:
    ADR-013 — Desktop-Tier Performance Architecture
    (`../../docs/adr/ui-layout/013-desktop-tier-performance.md`).
