import { usePluginsStore } from "../store";

export const usePlugins = () => {
  const plugins = usePluginsStore((s) => s.plugins);
  const isLoading = usePluginsStore((s) => s.isLoading);
  const error = usePluginsStore((s) => s.error);
  const loadPlugins = usePluginsStore((s) => s.loadPlugins);
  const togglePlugin = usePluginsStore((s) => s.togglePlugin);
  const runCommand = usePluginsStore((s) => s.runCommand);

  return { plugins, isLoading, error, loadPlugins, togglePlugin, runCommand };
};
