/**
 * Declarative module and command preloading (ADR-077).
 *
 * Decouples secondary script loading (command registrations, search modals,
 * settings registrations) from UI layout component render lifecycles,
 * preventing V8 compilation competition during critical first frames.
 */

let preloaded = false;

/**
 * Schedules preloading of non-critical command chunks and lazy overlays
 * during browser idle time (or fallback timer).
 */
export function scheduleDeferredPreloads(): void {
  if (preloaded) return;
  preloaded = true;

  const idle =
    typeof window !== "undefined" && window.requestIdleCallback
      ? window.requestIdleCallback
      : (cb: () => void) => setTimeout(cb, 200);

  idle(() => {
    // Command registrations (register side effects for palette / keybindings)
    void import("../shared/commands/editorCommands");
    void import("../shared/commands/tableCommands");
    void import("../features/tasks/lib/commands");
    void import("../features/templates/lib/commands");
    if (import.meta.env.DEV || __VITE_BENCH__) {
      void import("../shared/commands/devBenchmarks");
    }

    // Overlay chunks (search / quick switcher / settings sections)
    void import("../features/search/components/QuickSwitcher");
    void import("../features/search/components/SearchModal");
    void import("../features/settings/lib/registrations");
  });
}
