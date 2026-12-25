import type { ReactNode } from "react";
import { signal, type ReadonlySignal } from "@workspace/utils/pure";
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

const rosterSignal = signal<CommunityPluginRoster | null>(null);

/** Reactive roster read by the native Community plugins section. */
export const communityPluginsSignal: ReadonlySignal<CommunityPluginRoster | null> =
  rosterSignal;

/**
 * Provider bridge kept compatible with the shared React CommunityPluginProvider
 * until #647 moves plugin-roster wiring onto the host. The wrapper captures
 * the roster into the signal without importing React at runtime.
 */
export const CommunityPluginContext = {
  Provider(props: {
    value: CommunityPluginRoster | null;
    children?: ReactNode;
  }): ReactNode {
    rosterSignal.set(props.value);
    return props.children ?? null;
  },
};
