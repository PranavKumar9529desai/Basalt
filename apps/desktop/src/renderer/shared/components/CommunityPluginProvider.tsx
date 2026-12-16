import { useMemo, type ReactNode } from "react";

import { CommunityPluginContext } from "../../features/settings";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts that must stay out of the boot graph
import { usePlugins } from "../../features/plugins/hooks/usePlugins";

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
