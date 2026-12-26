// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  ASSET_FORMATS,
  LEAF_EXTENSIONS,
  VAULT_COMPOUND_FORMATS,
  extensionOf,
  type VaultCapabilities,
} from "@workspace/utils";
import { ViewRegistry } from "../shared/app/ViewRegistry";
import type { EditorViewServices } from "../features/editor/types";
import { registerBuiltinViews } from "./registrations";
import { createVaultPresentation } from "../shared/app/vaultPresentation";

const builtinOptions = {
  services: {} as EditorViewServices,
  presentation: createVaultPresentation(),
  getEscapeRoot: async () => {
    throw new Error("vendor escape root not used");
  },
};

function capabilitiesFor(extension: string): VaultCapabilities | undefined {
  const lower = extension.toLowerCase();
  const compound = VAULT_COMPOUND_FORMATS.find((row) => row.suffix === lower);
  if (compound) return compound.capabilities;
  return ASSET_FORMATS[extensionOf(`probe${lower}`)]?.capabilities;
}

describe("quick switcher registry coverage", () => {
  it("every built-in leaf extension is registered and switcher-visible", () => {
    const views = new ViewRegistry();
    registerBuiltinViews((view) => views.register(view), builtinOptions);
    const failures: string[] = [];
    const leafExtensions = Object.values(LEAF_EXTENSIONS).flat();

    for (const ext of leafExtensions) {
      if (views.viewTypeForPath(`probe${ext}`) === null) {
        failures.push(`${ext}: no built-in view claims it in app.views`);
      }
      const capabilities = capabilitiesFor(ext);
      if (!capabilities) {
        failures.push(`${ext}: missing from the generated vault format table`);
      } else if (!capabilities.inSwitcher) {
        failures.push(`${ext}: inSwitcher is false in the generated table`);
      }
    }

    for (const view of views.getAll()) {
      if (view.pluginId !== undefined) continue;
      for (const ext of view.extensions ?? []) {
        if (!(leafExtensions as readonly string[]).includes(ext.toLowerCase()))
          continue;
        if (!capabilitiesFor(ext)?.inSwitcher) {
          failures.push(
            `${ext}: registered by ${view.type} but absent from switcher`,
          );
        }
      }
    }

    expect(failures).toEqual([]);
  });
});
