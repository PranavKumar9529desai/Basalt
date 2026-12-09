import { expectSuccess, queries } from "@workspace/platform";
import type { IDisposable } from "@workspace/utils";
import { viewRegistry, type ViewRegistry } from "@workspace/views";

/**
 * Sync the active plugin-registered leaf extensions to the core process
 * (ADR-0129, #334): `viewRegistry` register/unregister bursts (plugin
 * reconcile disposes and re-registers every view) coalesce into one
 * `set_plugin_leaf_extensions` call, sent only when the normalized set
 * actually changes — the core suggest cache then invalidates exactly on
 * register/unregister/disable, with no call per keystroke or per reconcile.
 */
export function startPluginExtensionSync(
  registry: ViewRegistry = viewRegistry,
  sync: (extensions: string[]) => Promise<unknown> = (extensions) =>
    queries
      .set_plugin_leaf_extensions({ extensions })
      .then(expectSuccess),
): IDisposable {
  let lastSent: string[] | null = null;
  let scheduled = false;
  let disposed = false;

  const flush = () => {
    scheduled = false;
    if (disposed) return;
    const next = registry.pluginLeafExtensions();
    if (
      lastSent !== null &&
      lastSent.length === next.length &&
      lastSent.every((ext, index) => ext === next[index])
    ) {
      return;
    }
    lastSent = next;
    void Promise.resolve(sync(next)).catch((error: unknown) => {
      // Let the next registry change retry this set instead of trusting it.
      if (lastSent === next) lastSent = null;
      console.warn("[plugins] leaf extension sync failed", error);
    });
  };

  const schedule = () => {
    if (scheduled || disposed) return;
    scheduled = true;
    queueMicrotask(flush);
  };

  const unsubscribe = registry.subscribe(schedule);
  schedule();

  return {
    dispose: () => {
      disposed = true;
      unsubscribe();
    },
  };
}
