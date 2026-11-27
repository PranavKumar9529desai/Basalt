import { app, type BrowserWindow, type WebContents } from 'electron';
import { coreHost } from '../coreHost';

// Captured at bundle time when build:prod:main / build:bench:main inline
// process.env.VITE_BENCH via `--env='VITE_BENCH*'`.
const BUILD_BENCH = process.env.VITE_BENCH === '1';

/** The suite is a dev/VITE_BENCH instrument; a release build has no such command. */
export function isBenchSessionAllowed(): boolean {
  return BUILD_BENCH || process.env.VITE_BENCH === '1' || !app.isPackaged;
}

export type BenchSessionAction = 'start' | 'end' | 'trim';

/** Bench launchers request V8 GC through BASALT_V8_FLAGS; Chromium reads the
 *  switch at startup, so main applies it before `ready` in dev/bench builds. */
export function shouldExposeBenchGc(
  env: NodeJS.ProcessEnv = process.env,
  packaged = app.isPackaged,
): boolean {
  return (
    (BUILD_BENCH || env.VITE_BENCH === '1' || !packaged) &&
    env.BASALT_V8_FLAGS?.includes('--expose-gc') === true
  );
}

/**
 * Owns the host half of a benchmark suite session. The previous
 * `backgroundThrottling` value belongs to the session, not to whichever window
 * happens to be current when the suite ends, so it is captured once and
 * restored on the same `WebContents` even after focus changes or window close.
 */
export class BenchSessionController {
  private active = false;
  private savedThrottling: boolean | null = null;
  private trackedContents: WebContents | null = null;
  private readonly cleanupWindows = new WeakSet<BrowserWindow>();

  get isActive(): boolean {
    return this.active;
  }

  handle(args: Record<string, unknown>, window: BrowserWindow | null): boolean {
    if (!isBenchSessionAllowed()) {
      throw new Error(
        'host_bench_session is available in dev and VITE_BENCH builds only',
      );
    }

    switch (args.action as BenchSessionAction) {
      case 'start':
        this.start(window);
        return true;
      case 'end':
        this.end();
        return true;
      case 'trim':
        this.trim();
        return true;
      default:
        throw new Error(
          `host_bench_session: unsupported action ${String(args.action)}`,
        );
    }
  }

  start(window: BrowserWindow | null): void {
    if (!window || window.isDestroyed()) return;

    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();

    const contents = window.webContents;
    if (!this.active) {
      this.savedThrottling = contents.backgroundThrottling;
      this.trackedContents = contents;
      this.watchClose(window);
    }
    // Re-apply on every start: an external actor may have re-enabled throttling
    // between reps, so a second start keeps the value captured on the first.
    contents.backgroundThrottling = false;
    this.active = true;
  }

  end(): void {
    // Restore even after a failed rep, so the host does not stay throttled.
    if (this.trackedContents && !this.trackedContents.isDestroyed()) {
      this.trackedContents.backgroundThrottling = this.savedThrottling ?? true;
    }
    this.trackedContents = null;
    this.savedThrottling = null;
    this.active = false;
  }

  trim(): void {
    coreHost.trim();
  }

  private watchClose(window: BrowserWindow): void {
    if (this.cleanupWindows.has(window)) return;
    this.cleanupWindows.add(window);
    window.once('closed', () => this.end());
  }
}

export const benchSession = new BenchSessionController();
