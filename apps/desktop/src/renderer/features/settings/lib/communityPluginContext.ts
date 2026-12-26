import { signal, type ReadonlySignal } from "@workspace/utils/pure";
import type { PluginInfo } from "../../plugins/types";

/**
 * CommunityPluginRoster — the plugin manager data the "Community plugins"
 * section renders. Host presentation owns one roster signal instance.
 */
export interface CommunityPluginRoster {
  plugins: PluginInfo[];
  isLoading: boolean;
  error: string | null;
  loadPlugins: () => Promise<void>;
  togglePlugin: (id: string, enabled: boolean) => Promise<void>;
}

export interface CommunityRosterStore {
  readonly roster: ReadonlySignal<CommunityPluginRoster | null>;
  set(roster: CommunityPluginRoster | null): void;
  dispose(): void;
}

export function createCommunityRosterStore(): CommunityRosterStore {
  const rosterSignal = signal<CommunityPluginRoster | null>(null);
  return {
    roster: rosterSignal,
    set(roster): void {
      rosterSignal.set(roster);
    },
    dispose(): void {
      rosterSignal.set(null);
    },
  };
}
