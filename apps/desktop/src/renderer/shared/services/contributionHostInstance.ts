import { commandDeclarationServices } from "@workspace/keybindings";
import { viewRegistry } from "@workspace/views";

import { runPluginCommand } from "../../features/plugins";
import { ContributionHost } from "./ContributionHost";

export { featureOwner, pluginOwner } from "./ContributionHost";

export const contributionHost = new ContributionHost({
  commands: commandDeclarationServices,
  views: viewRegistry,
  runPluginCommand: (ownerId, commandId) => {
    void runPluginCommand(commandId).catch((error) => {
      console.error(`[plugin command error] ${ownerId}:${commandId}`, error);
    });
  },
});
