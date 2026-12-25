import { describe, expect, it } from "vitest";
import { registerBuiltinViews } from "./registrations";
import {
  getLegacyViewAllowlist,
  getLegacyViewDeletionLedger,
  isAllowlistedLegacyView,
} from "./legacyViewBridge";

describe("LegacyViewBridge allowlist", () => {
  it("covers every built-in view registered during Stage 2", () => {
    const registered: string[] = [];
    registerBuiltinViews((descriptor) => {
      registered.push(descriptor.type);
    });

    const allowlist = getLegacyViewAllowlist();
    for (const type of registered) {
      expect(allowlist.has(type), `missing allowlist entry for ${type}`).toBe(
        true,
      );
      expect(isAllowlistedLegacyView(type)).toBe(true);
    }
  });

  it("allows plugin-contributed views carrying pluginId and rejects unknown views", () => {
    expect(isAllowlistedLegacyView("unlisted-view")).toBe(false);
    expect(
      isAllowlistedLegacyView("plugin-custom-view", { pluginId: "my-plugin" }),
    ).toBe(true);
  });

  it("records a deletion stage and target for every ledger entry", () => {
    const ledger = getLegacyViewDeletionLedger();
    expect(ledger.length).toBeGreaterThan(0);
    for (const entry of ledger) {
      expect(["stage-3", "stage-4"]).toContain(entry.stage);
      expect(["native-basalt-view", "vendor-island", "dev-only"]).toContain(
        entry.target,
      );
    }
  });
});
