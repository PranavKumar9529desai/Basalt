import { commandDeclarationServices } from "@workspace/keybindings/pure";
import type { ViewDescriptorInput } from "../app";
import { getAppRuntime } from "../actions/appRuntimeRef";

import { runPluginCommand } from "../../features/plugins";
import { ContributionHost } from "./ContributionHost";

export { featureOwner, pluginOwner } from "./ContributionHost";

export const contributionHost = new ContributionHost({
  commands: commandDeclarationServices,
  views: {
    register: (descriptor: ViewDescriptorInput) =>
      getAppRuntime()?.app.views.register(descriptor) ?? { dispose() {} },
  },
  runPluginCommand: (ownerId, commandId) => {
    void runPluginCommand(commandId).catch((error) => {
      console.error(`[plugin command error] ${ownerId}:${commandId}`, error);
    });
  },
});
