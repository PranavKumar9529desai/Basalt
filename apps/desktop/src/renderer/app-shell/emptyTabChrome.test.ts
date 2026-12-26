import { describe, expect, it } from "vitest";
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

describe("New tab chrome", () => {
  it("registers the New tab view with its canonical glyph", () => {
    const views = new ViewRegistry();
    registerBuiltinViews((view) => views.register(view), builtinOptions);
    expect(views.get("empty")?.name).toBe("New tab");
    expect(views.get("empty")?.glyph).toBe("file-text");
    expect(views.getIcon("empty")).toBe("file-text");
  });
});
