import { signal, type ReadonlySignal } from "@workspace/utils/pure";
import type { PluginInfo } from "../../plugins/types";

/**
 * CommunityPluginRoster — the plugin manager data the "Community plugins"
 * section renders. The plugins feature owns the store; app-shell wires the
 * roster into this pure signal bridge.
 */
export interface CommunityPluginRoster {
  plugins: PluginInfo[];
  isLoading: boolean;
  error: string | null;
  loadPlugins: () => Promise<void>;
  togglePlugin: (id: string, enabled: boolean) => Promise<void>;
}

const rosterSignal = signal<CommunityPluginRoster | null>(null);

/** Reactive roster read by the native Community plugins section. */
export const communityPluginsSignal: ReadonlySignal<CommunityPluginRoster | null> =
  rosterSignal;

/** Publish the active host plugin roster (or clear it on vault teardown). */
export function setCommunityPluginRoster(
  roster: CommunityPluginRoster | null,
): void {
  rosterSignal.set(roster);
}
