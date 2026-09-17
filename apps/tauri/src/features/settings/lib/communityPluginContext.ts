import { createContext, useContext } from "react";

import type { PluginInfo } from "../../plugins/types";

/**
 * CommunityPluginRoster — the plugin manager data the "Community plugins"
 * section renders. The plugins feature owns the store; the wiring in
 * shared/CommunityPluginProvider feeds it here so the settings feature
 * never imports another feature's logic (CONVENTIONS §2.2 — types only).
 */
export interface CommunityPluginRoster {
  plugins: PluginInfo[];
  isLoading: boolean;
  error: string | null;
  loadPlugins: () => Promise<void>;
  togglePlugin: (id: string, enabled: boolean) => Promise<void>;
}

export const CommunityPluginContext = createContext<CommunityPluginRoster | null>(
  null,
);

export function useCommunityPlugins(): CommunityPluginRoster {
  const roster = useContext(CommunityPluginContext);
  if (!roster) {
    throw new Error(
      "useCommunityPlugins must be used within a CommunityPluginProvider",
    );
  }
  return roster;
}