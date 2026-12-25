import { useMemo, type ReactNode } from "react";

import { CommunityPluginContext } from "../../features/settings";
import { usePlugins } from "../../features/plugins";

/**
 * CommunityPluginProvider — feeds the plugins feature's store into the
 * settings "Community plugins" section via its context. The cross-feature
 * wiring lives here (shared/ owns all orchestration, CONVENTIONS §2.3);
 * app-shell mounts it around the settings modal.
 */
export function CommunityPluginProvider({ children }: { children: ReactNode }) {
  const { plugins, isLoading, error, loadPlugins, togglePlugin } = usePlugins();
  const value = useMemo(
    () => ({ plugins, isLoading, error, loadPlugins, togglePlugin }),
    [plugins, isLoading, error, loadPlugins, togglePlugin],
  );
  return (
    <CommunityPluginContext.Provider value={value}>
      {children}
    </CommunityPluginContext.Provider>
  );
}
