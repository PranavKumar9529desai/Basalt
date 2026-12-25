import type { CommandDeclarationServices } from "@workspace/commands/pure";
import type { ViewDescriptorInput } from "../app";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { runPluginCommand } from "../../features/plugins";
import { ContributionHost } from "./ContributionHost";

export { featureOwner, pluginOwner } from "./ContributionHost";

export interface CreateContributionHostOptions {
  readonly commands: CommandDeclarationServices;
  readonly registerView?: (descriptor: ViewDescriptorInput) => { dispose(): void };
  readonly runPluginCommand?: (ownerId: string, commandId: string) => void;
}

/**
 * Build a host- or vault-scoped `ContributionHost` bound to explicit command
 * declaration services. No module singleton exists (ADR-0149).
 */
export function createContributionHost(
  options: CreateContributionHostOptions,
): ContributionHost {
  return new ContributionHost({
    commands: options.commands,
    views: {
      register:
        options.registerView ??
        ((descriptor: ViewDescriptorInput) =>
          getAppRuntime()?.app.views.register(descriptor) ?? { dispose() {} }),
    },
    runPluginCommand:
      options.runPluginCommand ??
      ((ownerId, commandId) => {
        void runPluginCommand(commandId).catch((error) => {
          console.error(`[plugin command error] ${ownerId}:${commandId}`, error);
        });
      }),
  });
}
