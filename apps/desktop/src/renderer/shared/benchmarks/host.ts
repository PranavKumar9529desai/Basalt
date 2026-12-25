import { getLiveEndpoints } from "../session/liveEndpoints";
/**
 * DesktopBenchHost — the renderer half of a benchmark session. Implements the
 * kernel's `BenchEnvironment` so focus/throttling, backend trim, and V8 GC are
 * owned by one place instead of each command. All IPC is best-effort so a
 * headless test (or a non-bench build without the host command) still runs.
 */
import { expectSuccess } from "@workspace/platform";
import type {
  BenchEnvironment,
  BenchEntryRef,
} from "@workspace/benchmarks/lifecycle";

export interface DesktopBenchHostOptions {
  /** Resolve when a surface's lifecycle ends (trace/report flush). */
  onEntryFinish?(surfaceId: string): void | Promise<void>;
  /** Observe the entry beginning (partial-report routing). */
  onEntryBegin?(entry: BenchEntryRef): void;
}

function nextFrame(): Promise<void> {
  return new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      let settled = false;
      let id = 0;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      // Wayland / unmapped windows can suppress `wl_surface.frame` callbacks
      // even with `--disable-background-timer-throttling`; bound the settle
      // wait so `onSessionStart` and `quiesce` cannot deadlock.
      const timer = setTimeout(() => {
        if (typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(id);
        }
        done();
      }, 100);
      id = requestAnimationFrame(done);
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/** Drain a couple of paint frames to keep palette/focus transitions out of
 *  the first measured phase. */
export async function settleBenchHost(): Promise<void> {
  await nextFrame();
  await nextFrame();
}

async function hostAction(action: "start" | "end" | "trim"): Promise<void> {
  try {
    expectSuccess(await getLiveEndpoints().hostCommands.host_bench_session({ action }));
  } catch {
    // A non-bench host (or a headless mock) has no such command. The suite
    // still runs; only the focus/throttle or trim optimization is skipped.
  }
}

export class DesktopBenchHost implements BenchEnvironment {
  private readonly options: DesktopBenchHostOptions;

  constructor(options: DesktopBenchHostOptions = {}) {
    this.options = options;
  }

  async onSessionStart(): Promise<void> {
    await hostAction("start");
    // The palette closes just before the command body runs; give its exit
    // animation and the host focus change two frames to land.
    await settleBenchHost();
  }

  async onSessionEnd(): Promise<void> {
    // Unconditional so a failed start still restores backgroundThrottling.
    await hostAction("end");
  }

  async quiesce(scope: "tier" | "entry" | "session"): Promise<void> {
    await settleBenchHost();
    if (scope === "entry" || scope === "session") {
      await hostAction("trim");
    }
    const gc = (globalThis as { gc?: unknown }).gc;
    if (typeof gc === "function") gc();
  }

  onEntryStart(entry: BenchEntryRef): void {
    this.options.onEntryBegin?.(entry);
  }

  async onEntryEnd(entry: BenchEntryRef): Promise<void> {
    await this.options.onEntryFinish?.(entry.id);
  }
}
