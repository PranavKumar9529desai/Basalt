import { useCallback, useSyncExternalStore } from "react";
import {
  getPluginHostClient,
  getPluginRegistrySnapshot,
  subscribePluginHostClient,
} from "../lib/pluginClientRef";

export const usePlugins = () => {
  const snapshot = useSyncExternalStore(
    subscribePluginHostClient,
    getPluginRegistrySnapshot,
  );
  const client = getPluginHostClient();

  const loadPlugins = useCallback(async () => {
    await getPluginHostClient()?.loadPlugins();
  }, []);

  const togglePlugin = useCallback(async (id: string, enabled: boolean) => {
    await getPluginHostClient()?.setEnabled(id, enabled);
  }, []);

  return {
    plugins: snapshot.plugins,
    isLoading: client?.isLoading ?? false,
    error: client?.error ?? null,
    loadPlugins,
    togglePlugin,
  };
};
