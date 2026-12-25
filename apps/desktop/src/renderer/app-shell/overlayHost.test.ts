// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { OverlayHost } from "./overlayHost";

describe("OverlayHost", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("shows, updates, and hides the imperative vault transition overlay", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const host = new OverlayHost(root);

    expect(host.isTransitionVisible).toBe(false);
    host.showTransition("Saving workspace…");
    expect(host.isTransitionVisible).toBe(true);
    expect(root.textContent).toContain("Saving workspace…");

    host.updateTransition("Loading vault cache…");
    expect(root.textContent).toContain("Loading vault cache…");

    host.hideTransition();
    expect(host.isTransitionVisible).toBe(false);
    host.dispose();
  });

  it("renders boot failure recovery buttons using vanilla primitives and surfaces reset errors", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const host = new OverlayHost(root);
    const onReload = vi.fn();
    const resetGate = Promise.withResolvers<void>();
    const onResetLayout = vi.fn(() => resetGate.promise);

    host.showBootError(new Error("boom"), { onReload, onResetLayout });
    expect(host.isBootErrorVisible).toBe(true);
    expect(root.textContent).toContain("Workspace failed to load");
    expect(root.textContent).toContain("boom");

    const reloadBtn = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Reload Basalt"]',
    );
    const resetBtn = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Reset workspace layout"]',
    );
    expect(reloadBtn).not.toBeNull();
    expect(resetBtn).not.toBeNull();

    reloadBtn!.click();
    expect(onReload).toHaveBeenCalledTimes(1);

    resetBtn!.click();
    expect(resetBtn!.disabled).toBe(true);
    expect(resetBtn!.textContent).toBe("Resetting layout…");

    resetGate.reject(new Error("permission denied"));
    await vi.waitFor(() => {
      expect(root.textContent).toContain("Reset failed: permission denied");
    });
    expect(resetBtn!.disabled).toBe(false);
    expect(resetBtn!.textContent).toBe("Reset workspace layout");

    host.dispose();
    expect(host.isBootErrorVisible).toBe(false);
  });

  it("manages lazy overlay stack entries and notifies subscribers", () => {
    const host = new OverlayHost();
    const listener = vi.fn();
    const off = host.subscribe(listener);

    host.openOverlay({ id: "settings", kind: "settings" });
    host.openOverlay({ id: "search", kind: "search", payload: { q: "abc" } });
    expect(host.getOverlays()).toHaveLength(2);
    expect(listener).toHaveBeenCalledTimes(2);

    host.closeOverlay("settings");
    expect(host.getOverlays().map((e) => e.id)).toEqual(["search"]);

    host.clearOverlays();
    expect(host.getOverlays()).toEqual([]);

    off();
    host.openOverlay({ id: "palette", kind: "command-palette" });
    expect(listener).toHaveBeenCalledTimes(4);
    host.dispose();
  });
});
