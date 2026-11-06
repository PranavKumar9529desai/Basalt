import type { ReactNode } from "react";

import { CommunityPluginContext } from "../../features/settings";
import { usePlugins } from "../../features/plugins";

/**
 * CommunityPluginProvider — feeds the plugins feature's store into the
 * settings "Community plugins" section via its context. The cross-feature
 * wiring lives here (shared/ owns all orchestration, CONVENTIONS §2.3);
 * app-shell mounts it around the settings modal.
 */
export function CommunityPluginProvider({ children }: { children: ReactNode }) {
  const roster = usePlugins();
  return (
    <CommunityPluginContext.Provider value={roster}>
      {children}
    </CommunityPluginContext.Provider>
  );
}
