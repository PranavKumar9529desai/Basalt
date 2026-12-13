/**
 * Benchmark surface spec — the ONE thing a surface contributor writes.
 *
 * (ADR-045) Declarative: `mount`/`unmount` are the only imperative residue
 * (the two leaf-specific actions that cannot be declared); the kernel owns
 * tier/phase iteration, warmup/reps, timing physics, restoration, and
 * report conformance. A driver author cannot forget restoration, cannot
 * write a non-conformant report, and never touches a clock.
 */
import type { StatRow } from "./harness";
import type { BenchEnvironment, BenchTraceHandle } from "./lifecycle";

/** Platform verbs a mount may need. Implemented once in the app layer
 *  (host IPC + the imperative workspace), faked in headless tests. The kernel wraps
 *  these to track every resource a tier opens, so cleanup is guaranteed. */
export interface MountHook {
  /** Vault instant-create + write content + open the tab. Returns the path. */
  openFixtureTab(name: string, content: string): Promise<string>;
  /** Open a workbench view tab (openView). Returns the tab id. */
  openViewTab(viewType: string, title: string): Promise<string>;
  /** Open an EXISTING fixture file as a tab — no write. Creation is the
   *  caller's job, timed OUT of the measured window (editor file-open
   *  benches: the fixture must exist before the timed rep starts, so the
   *  write cost never pollutes the read→parse→mount→paint measurement).
   *  Returns the tab id; the kernel closes the tab per rep, and the
   *  underlying file is the caller's to create/free. */
  openStored(
    path: string,
    opts?: { viewType?: string; title?: string },
  ): Promise<string>;
  /** Close a tab by id (force). */
  closeTab(tabId: string): Promise<void>;
  /** Create a fixture FILE without opening a tab (e.g. search-preview backing
   *  files). Tier-lifetime: the kernel deletes it once per tier, not per rep. */
  writeFixtureFile(name: string, content: string): Promise<string>;
}

export type BenchServices = MountHook & {
  /** Close the fixture tab then delete the vault file. */
  deleteFixtureTab(path: string): Promise<void>;
  /** Write a benchmark report markdown file via the host seam. */
  writeReport?(fileName: string, contents: string): Promise<string>;
};

export interface TierDef<Fixture> {
  /** Report's tier column ("5k", "25k", "100KB", "vault"). Unique per spec. */
  id: string;
  /** Deterministic synthetic data for this tier; PURE (no hook). */
  build(): Fixture | Promise<Fixture>;
}

/** What one measured interaction receives. */
export interface PhaseCtx<Leaf, Fixture> {
  /** Opaque handle from the most recent mount; the kernel never inspects it
   *  (undefined for specs without a mount phase). */
  leaf: Leaf | undefined;
  /** This tier's built fixture. */
  fixture: Fixture;
  /** Rep index across warmup+reps for this phase+tier, 0-based — drivers
   *  alternate inputs on parity (`i % k`). */
  i: number;
}

/** A measured interaction kind. The kernel times the dispatch. */
export interface InteractionPhase<Leaf, Fixture> {
  id: string;
  /**
   * The dispatch. May be:
   *  - sync (`void`) — timed with `step()`: flushSync commit + painted frame
   *    → full commit+paint row. Use for store mutations / synchronous
   *    imperative calls that render on the main thread.
   *  - async (`Promise<void>`) — timed as dispatch → promise resolution →
   *    next painted frame (paint-only row). CONTRACT: the promise MUST
   *    resolve after the frame showing the interaction's effect; off-thread
   *    surfaces (graph worker round-trip) must resolve on scene-painted,
   *    not dispatch-ack, or the measurement lies.
   */
  run(ctx: PhaseCtx<Leaf, Fixture>): void | Promise<void>;
  /** Row annotation. */
  note?: string;
  /** Per-phase warmup override. */
  warmup?: number;
  /** Per-phase measured reps override. */
  reps?: number;
  /** Row classification; defaults to "interaction". Use "point" for single-rep convergence rows. */
  kind?: "interaction" | "point";
  /** Restore the leaf to its post-mount baseline before each measured rep
   *  (NOT timed — the kernel settles before AND after). Interaction reps
   *  otherwise mutate the same leaf cumulatively, which folds heterogeneous
   *  work into one stat row (canvas install grew 200→5200 nodes across
   *  reps, and stale mid-rep state reads could collide on ids). Required
   *  for any phase whose run mutates the leaf. */
  reset?(ctx: PhaseCtx<Leaf, Fixture>): void | Promise<void>;
  /** Real-world gap BETWEEN reps (human keystroke cadence, debounce
   *  windows, async preview loads). NOT timed. */
  settleMs?: number;
  /** Verdict yardstick for this phase in ms (default: the 16.67ms frame
   *  budget). Set it when one interaction legitimately spans several frames
   *  — e.g. a 10-tap storm's ≈10 frames — so the summary judges it against
   *  its own budget instead of one frame. */
  budgetMs?: number;
}

/** Cold-open phase: the kernel remounts per rep (unmount → settle → timed
 *  mount → settle), so worker boot / file load / first paint land inside the
 *  measured window. After the final rep the leaf stays mounted for the
 *  interaction phases. MUST precede all interaction phases. */
export interface MountPhase {
  id: string;
  kind: "mount";
  note?: string;
  /** Per-phase warmup override. */
  warmup?: number;
  reps?: number;
  /** Cold-open target in ms. Mounts are never flagged as "over budget"; the
   *  figure documents the phase's own target in the row. */
  budgetMs?: number;
}

export type PhaseDef<Leaf, Fixture> =
  | InteractionPhase<Leaf, Fixture>
  | MountPhase;

export interface SurfaceSpec<Leaf = unknown, Fixture = unknown> {
  /** Open the live leaf + install the fixture; resolve only when the leaf
   *  is interactive (worker handshake done, file loaded, first frame
   *  ready). Accepts the MountHook for platform verbs. */
  mount(h: MountHook, fixture: Fixture): Promise<Leaf>;
  /** Restore the app — invoked unconditionally after every successful
   *  mount (platform cleanup — fixture deletion, tab close — is the
   *  kernel's, not the driver's). */
  unmount(leaf: Leaf): void | Promise<void>;
  tiers: TierDef<Fixture>[];
  phases: PhaseDef<Leaf, Fixture>[];
  /** Default measured reps per phase (run option overrides; per-phase
   *  reps override this). */
  reps?: number;
}

/** Procedural escape hatch for benches that don't drive a leaf — the editor
 *  typing bench. The driver owns timing; the framework owns folding/
 *  reporting. */
export interface DirectSpec {
  timeoutMs?: number;
  run(): Promise<{ rows: StatRow[]; notes?: string[] }>;
}

/** The static registration stub — tiny, gated by DEV || __VITE_BENCH__ in
 *  the app layer; `load()` dynamically imports the heavy spec so feature
 *  code never enters plain prod bundles. */
export interface BenchmarkEntry {
  id: string;
  name: string;
  load(): Promise<SurfaceSpec | DirectSpec>;
}

/** Progress events emitted by the kernel during a run. */
export interface ProgressUpdate {
  event: "tier-start" | "phase-start" | "rep" | "phase-end" | "tier-end";
  tier: string;
  phase?: string;
  /** 1-based, warmup + measured combined. */
  rep?: number;
  reps?: number;
  /** The completed phase's stats (on "phase-end"). */
  row?: StatRow;
}

export interface RunOptions {
  /** Default 6. */
  warmup?: number;
  /** Default 20. */
  reps?: number;
  /** Outer watchdog cap (ms): any surface await — tier build, mount,
   *  unmount, phase reset, or async step — that outlives this becomes an
   *  ERROR" TIMEOUT row, and the run continues. A hung surface must surface
   *  as data + a complete summary, never a silent stall of `dev:bench:all`.
   *  Default 120000. `<= 0` disables the watchdog. */
  timeoutMs?: number;
  /** Per-rep progress callback — makes long bench runs visible in the
   *  live app and lets the app layer write partial reports. */
  onProgress?: (update: ProgressUpdate) => void;
  /** Optional host adapter for inter-tier/inter-entry quiescence, cadence
   *  probing, and session lifecycle hooks. */
  environment?: BenchEnvironment;
  /** Trace handle whose enable/reset and teardown the runner owns. Defaults
   *  to the shared `benchTrace`. */
  trace?: BenchTraceHandle;
  /** Set false to leave trace lifecycle to the caller. Defaults to true. */
  manageTrace?: boolean;
  /** Optional list of tier ids to run; when provided and non-empty, unknown ids throw. */
  tierFilter?: readonly string[];
}

export interface SurfaceRun {
  id: string;
  name: string;
  rows: StatRow[];
  notes: string[];
  failed: boolean;
  error?: string;
}

export function isMountPhase<Leaf, Fixture>(
  p: PhaseDef<Leaf, Fixture>,
): p is MountPhase {
  // The mount/interaction split is "has a run() dispatch" — mirror the
  // kernel's DirectSpec discrimination rather than a kind flag.
  return !("run" in p);
}
