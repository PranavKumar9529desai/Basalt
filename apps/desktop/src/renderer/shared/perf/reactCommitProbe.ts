/**
 * React commit recorder for the `react_probe` agent tool.
 *
 * React only tells the outside world about commits through
 * `__REACT_DEVTOOLS_GLOBAL_HOOK__`, and it reads that hook once, while
 * `react-dom` evaluates. The hook itself is installed by the inline tap in
 * `index.html` (see `apps/desktop/vite/plugins.ts`); this module attaches the
 * fibre walk to it when the agent layer installs, which is after the first
 * paint and before any probe runs.
 *
 * Cheap when idle: a disabled recorder does no work beyond one counter that
 * the tap already maintains.
 */
/** A React fiber, reduced to the fields the recorder reads. */
interface FiberNode {
  tag: number;
  type: unknown;
  alternate: FiberNode | null;
  child: FiberNode | null;
  sibling: FiberNode | null;
  actualDuration?: number;
}

export interface ReactNameStat {
  name: string;
  commits: number;
  mounts: number;
  maxActualDuration: number;
}

export interface ReactProbeStats {
  /** Commits seen since the last reset, recorded or not. */
  commits: number;
  /** Component mounts (first appearance of a fiber without an alternate). */
  mounts: number;
  names: ReactNameStat[];
  fibersWalked: number;
  /** True when a commit exceeded the walk budget, so `names` is partial. */
  truncated: boolean;
  enabled: boolean;
  /** True for a profiling build, where `actualDuration` is populated. */
  durations: boolean;
}

interface ReactProbeHandle {
  reset: () => void;
  setEnabled: (on: boolean) => void;
  stats: () => ReactProbeStats;
}

declare global {
  interface Window {
    __basaltReactProbe?: ReactProbeHandle;
    /** Installed by the inline tap; increments on every React commit. */
    __basaltCommitCount?: number;
    /** The recorder the tap forwards each committed root to. */
    __basaltHookTap?: (root: { current: FiberNode | null }) => void;
  }
}

/** Fibers visited per commit; a 25k-row list would otherwise be walked whole. */
const MAX_FIBERS = 20_000;
/** Named components kept in the rollup; the tail is irrelevant to a diagnosis. */
const MAX_NAMES = 200;

function componentName(fiber: FiberNode): string | null {
  const type = fiber.type as
    | { displayName?: string; name?: string; render?: { displayName?: string; name?: string }; type?: unknown }
    | string
    | null;
  if (!type) return null;
  if (typeof type === "string") return null;
  if (typeof type === "function") {
    const fn = type as { displayName?: string; name?: string };
    return fn.displayName ?? fn.name ?? null;
  }
  // forwardRef / memo wrap the component one level down.
  const inner = type.render ?? (type.type as { displayName?: string; name?: string } | undefined);
  return inner?.displayName ?? inner?.name ?? null;
}

function attach(): void {
  if (!window.__basaltReactProbe) {
    let enabled = false;
    let mounts = 0;
    let fibersWalked = 0;
    let truncated = false;
    let durations = false;
    let baseCount = window.__basaltCommitCount ?? 0;
    const byName = new Map<string, ReactNameStat>();

    const record = (root: { current: FiberNode | null }): void => {
      if (!enabled) return;
      const stack: FiberNode[] = root.current ? [root.current] : [];
      let walked = 0;
      while (stack.length > 0) {
        if (walked >= MAX_FIBERS) {
          truncated = true;
          break;
        }
        const fiber = stack.pop() as FiberNode;
        walked += 1;
        const name = componentName(fiber);
        if (name && fiber.tag !== 5) {
          let row = byName.get(name);
          if (!row) {
            if (byName.size >= MAX_NAMES) {
              truncated = true;
              stack.length = 0;
              break;
            }
            row = { name, commits: 0, mounts: 0, maxActualDuration: 0 };
            byName.set(name, row);
          }
          row.commits += 1;
          if (fiber.alternate === null) {
            row.mounts += 1;
            mounts += 1;
          }
          const duration = fiber.actualDuration;
          if (typeof duration === "number" && duration > 0) {
            durations = true;
            if (duration > row.maxActualDuration) row.maxActualDuration = duration;
          }
        }
        if (fiber.sibling) stack.push(fiber.sibling);
        if (fiber.child) stack.push(fiber.child);
      }
      fibersWalked += walked;
    };

    window.__basaltHookTap = record;
    window.__basaltReactProbe = {
      reset() {
        mounts = 0;
        fibersWalked = 0;
        truncated = false;
        durations = false;
        byName.clear();
        baseCount = window.__basaltCommitCount ?? 0;
      },
      setEnabled(on: boolean) {
        enabled = on;
      },
      stats() {
        return {
          commits: (window.__basaltCommitCount ?? 0) - baseCount,
          mounts,
          names: [...byName.values()].sort((a, b) => b.commits - a.commits),
          fibersWalked,
          truncated,
          enabled,
          durations,
        };
      },
    };
  }
  if (window.__basaltReactProbe) window.__basaltReactProbe.reset();
}

/** Attach the fibre walk to the committed tap. Safe to call more than once. */
export function installReactCommitProbe(): void {
  if (import.meta.env.DEV || __VITE_BENCH__) attach();
}
