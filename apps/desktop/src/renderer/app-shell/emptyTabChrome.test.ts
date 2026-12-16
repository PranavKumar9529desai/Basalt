import { describe, expect, it } from "vitest";
import { ViewRegistry } from "../shared/app/ViewRegistry";
import { registerBuiltinViews } from "./registrations";

describe("New tab chrome", () => {
  it("registers the New tab view with its canonical glyph", () => {
    const views = new ViewRegistry();
    registerBuiltinViews((view) => views.register(view));
    expect(views.get("empty")?.name).toBe("New tab");
    expect(views.get("empty")?.glyph).toBe("file-text");
    expect(views.getIcon("empty")).toBe("file-text");
  });
});
