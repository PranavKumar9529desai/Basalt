import { useCallback, useSyncExternalStore } from "react";
import {
  getPluginHostClient,
  getPluginViewSnapshot,
  subscribePluginHostClient,
} from "../lib/pluginClientRef";

export const usePlugins = () => {
  const snapshot = useSyncExternalStore(
    subscribePluginHostClient,
    getPluginViewSnapshot,
  );

  const loadPlugins = useCallback(async () => {
    await getPluginHostClient()?.loadPlugins();
  }, []);

  const togglePlugin = useCallback(async (id: string, enabled: boolean) => {
    await getPluginHostClient()?.setEnabled(id, enabled);
  }, []);

  return {
    plugins: snapshot.plugins,
    isLoading: snapshot.isLoading,
    error: snapshot.error,
    loadPlugins,
    togglePlugin,
  };
};
