import { commandDeclarationServices } from "@workspace/keybindings/pure";
import type { ViewDescriptorInput } from "../app";
import { getAppRuntime } from "../actions/appRuntimeRef";

// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts that must stay out of the boot graph
import { runPluginCommand } from "../../features/plugins/lib/api";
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
