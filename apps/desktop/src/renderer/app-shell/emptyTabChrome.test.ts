import { describe, expect, it } from "vitest";
import { viewRegistry } from "@workspace/views";
// Side-effect import: the boot-time registration list under test.
import "./registrations";

describe("New tab chrome", () => {
  it("registers the New tab view without an icon", () => {
    expect(viewRegistry.get("empty")?.name).toBe("New tab");
    expect(viewRegistry.get("empty")?.icon).toBeUndefined();
  });
});
