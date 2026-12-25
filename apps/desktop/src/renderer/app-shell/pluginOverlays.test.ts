// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { OverlayHost } from "./overlayHost";
import { createPluginOverlayController } from "./pluginOverlays";

describe("createPluginOverlayController", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("routes plugin notices through OverlayHost.notices, deduplicates, and dismisses by pluginId", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const host = new OverlayHost(root);
    const controller = createPluginOverlayController(host);

    const id1 = controller.showNotice({
      pluginId: "p1",
      message: "Hello plugin",
      timeoutMs: 0,
    });
    const dupId = controller.showNotice({
      pluginId: "p1",
      message: "Hello plugin",
      timeoutMs: 0,
    });
    expect(dupId).toBe(id1);

    controller.showNotice({
      pluginId: "p2",
      message: "Other plugin",
      timeoutMs: 0,
    });
    expect(host.notices.notices.get()).toHaveLength(2);
    expect(host.notices.notices.get().every((n) => n.source === "plugin")).toBe(true);

    controller.dismissNotices("p1");
    expect(host.notices.notices.get().map((n) => n.message)).toEqual([
      "Other plugin",
    ]);

    // WIT notices are untagged, so rollback clears every plugin-sourced
    // notice while leaving host-owned notices visible.
    host.notices.show({
      message: "Host notice",
      scope: "host",
      source: "host",
      timeoutMs: 0,
    });
    controller.showNotice({ message: "Untagged plugin notice", timeoutMs: 0 });
    controller.dismissNotices();
    expect(host.notices.notices.get().map((n) => n.message)).toEqual([
      "Host notice",
    ]);

    controller.dispose();
    host.dispose();
  });

  it("mounts native plugin modal on OverlayHost and closes on OK, Escape, or reset", () => {
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    trigger.focus();

    const root = document.createElement("div");
    document.body.appendChild(root);
    const host = new OverlayHost(root);
    const controller = createPluginOverlayController(host, { container: root });

    controller.showModal({ pluginId: "p1", title: "Notice", body: "Body text" });
    expect(controller.activeModal).toEqual({
      pluginId: "p1",
      title: "Notice",
      body: "Body text",
    });
    expect(host.getTopOverlay()?.id).toBe("plugin-modal");
    const modalEl = root.querySelector("[data-basalt-plugin-modal]");
    expect(modalEl).not.toBeNull();
    expect(modalEl?.textContent).toContain("Body text");

    // Closing a different plugin leaves p1's modal open.
    controller.closeModal("p2");
    expect(controller.activeModal).not.toBeNull();

    // OK button closes and restores focus.
    const okBtn = modalEl!.querySelector<HTMLButtonElement>('button[aria-label="OK"]');
    okBtn!.click();
    expect(controller.activeModal).toBeNull();
    expect(root.querySelector("[data-basalt-plugin-modal]")).toBeNull();
    expect(host.getTopOverlay()).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Escape closes a reopened modal.
    controller.showModal({ pluginId: "p1", title: "Esc", body: "Close me" });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(controller.activeModal).toBeNull();
    expect(root.querySelector("[data-basalt-plugin-modal]")).toBeNull();

    controller.dispose();
    host.dispose();
  });

  it("handles plugin prompt submit, cancel, timeout, stale id, and vault-switch reset", async () => {
    vi.useFakeTimers();
    const resolvePrompt = vi.fn(async () => {});
    const root = document.createElement("div");
    document.body.appendChild(root);
    const host = new OverlayHost(root);
    const controller = createPluginOverlayController(host, {
      container: root,
      resolvePrompt,
      promptTimeoutMs: 5000,
    });

    // Submit flow.
    controller.showPrompt({ pluginId: "p1", id: 1, title: "Your name?", placeholder: "Name" });
    const promptEl = root.querySelector("[data-basalt-plugin-prompt]");
    expect(promptEl).not.toBeNull();
    const input = promptEl!.querySelector("input")!;
    const okBtn = promptEl!.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(okBtn.disabled).toBe(true);

    input.value = "Basalt";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(okBtn.disabled).toBe(false);

    promptEl!.querySelector("form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await Promise.resolve();
    expect(resolvePrompt).toHaveBeenCalledWith(1, "Basalt");
    expect(controller.pendingPrompt).toBeNull();
    expect(root.querySelector("[data-basalt-plugin-prompt]")).toBeNull();

    // Cancel flow via Escape.
    controller.showPrompt({ pluginId: "p1", id: 2, title: "Cancel me" });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await Promise.resolve();
    expect(resolvePrompt).toHaveBeenCalledWith(2, null);
    expect(controller.pendingPrompt).toBeNull();

    // Timeout auto-cancels.
    controller.showPrompt({ pluginId: "p1", id: 3, title: "Timeout me" });
    vi.advanceTimersByTime(5000);
    await Promise.resolve();
    expect(resolvePrompt).toHaveBeenCalledWith(3, null);
    expect(controller.pendingPrompt).toBeNull();

    // Newer prompt replaces older; resolving stale id leaves newer open.
    controller.showPrompt({ pluginId: "p1", id: 4, title: "Old" });
    controller.showPrompt({ pluginId: "p1", id: 5, title: "New" });
    expect(resolvePrompt).toHaveBeenCalledWith(4, null);
    await controller.resolvePrompt(4, "late");
    expect(controller.pendingPrompt?.id).toBe(5);

    // Vault switch resets modal, prompt (cancelling guest), and notices.
    controller.showModal({ pluginId: "p1", title: "M", body: "B" });
    controller.showNotice({ pluginId: "p1", message: "N", timeoutMs: 0 });
    host.resetForVaultSwitch();
    expect(controller.activeModal).toBeNull();
    expect(controller.pendingPrompt).toBeNull();
    expect(host.notices.notices.get()).toEqual([]);
    expect(resolvePrompt).toHaveBeenCalledWith(5, null);

    controller.dispose();
    host.dispose();
  });
});
