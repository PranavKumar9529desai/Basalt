import { useMemo } from "react";

import { usePluginsStore } from "../store";

export interface PluginCommand {
  commandId: string;
  pluginName: string;
}

export const usePluginCommands = (): PluginCommand[] => {
  const plugins = usePluginsStore((s) => s.plugins);

  return useMemo(
    () =>
      plugins.flatMap((p) =>
        p.commands.map((cmd) => ({
          commandId: cmd,
          pluginName: p.name,
        })),
      ),
    [plugins],
  );
};
