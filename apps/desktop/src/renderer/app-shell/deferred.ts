/**
 * Declarative module and command preloading (ADR-038).
 *
 * Decouples secondary script loading (command registrations, settings
 * registrations) from UI layout component render lifecycles.
 * Leaves Frames 1–2 dedicated 100% to EditorView compilation and layout,
 * eliminating the historical 267ms post-paint V8 compile freeze.
 */

let preloaded = false;
let editorCommandsPromise: Promise<void> | null = null;

export function ensureEditorCommandsLoaded(): Promise<void> {
  if (!editorCommandsPromise) {
    editorCommandsPromise = (async () => {
      await import("../shared/commands/editorCommands");
      await import("../shared/commands/tableCommands");
    })();
  }
  return editorCommandsPromise;
}

/**
 * Schedules preloading of non-critical command chunks in cooperative idle
 * time, leaving initial frames dedicated to editor compilation.
 */
export function scheduleDeferredPreloads(): void {
  if (preloaded) return;
  preloaded = true;

  const run = async () => {
    try {
      await ensureEditorCommandsLoaded();
      await import("../features/tasks/lib/commands");
      await import("../features/templates/lib/commands");
      await import("../features/export/lib/commands");
      if (import.meta.env.DEV || __VITE_BENCH__) {
        await import("../shared/commands/devBenchmarks");
        await import("../shared/commands/devLens");
      }
    } catch {}

    // Dynamic import required for code splitting: defers settings panel schemas to idle window
    setTimeout(() => {
      void import("../features/settings/lib/registrations");
    }, 500);
  };

  if (typeof window !== "undefined") {
    if ("requestIdleCallback" in window) {
      requestIdleCallback(run);
    } else {
      setTimeout(run, 0);
    }
  }
}
