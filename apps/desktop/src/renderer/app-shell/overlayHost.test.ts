// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mountSettingsModal } from "../features/settings";
import {
  createSettingsModalStore,
  type SettingsModalController,
} from "../features/settings/runtime";
import {
  createVaultModalStore,
  type VaultModalStore,
} from "../features/vault/runtime";
import { createCommandService } from "@workspace/commands/pure";
import { createKeybindingService } from "@workspace/keybindings/pure";
import { mountVanillaPopover } from "@workspace/ui/components/ui/vanilla-primitive";
import { OverlayHost, type OverlayKind } from "./overlayHost";

let useVaultModalStore: VaultModalStore;
let useSettingsModalStore: SettingsModalController;

beforeEach(() => {
  useVaultModalStore = createVaultModalStore();
  useSettingsModalStore = createSettingsModalStore();
});

function makeVaultSource() {
  let snapshot = {
    isIndexing: false,
    progress: null as { total: number; indexed: number; percentage: number; phase: string } | null,
    settleEpoch: 0,
  };
  const listeners = new Set<() => void>();
  return {
    get indexingSnapshot() {
      return snapshot;
    },
    subscribeIndexing(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(next: typeof snapshot) {
      snapshot = next;
      for (const listener of listeners) listener();
    },
  };
}

describe("OverlayHost", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    vi.useRealTimers();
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

  it("captures/restores focus and closes stacked overlays LIFO on Escape", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "Launch";
    document.body.appendChild(trigger);
    trigger.focus();

    const host = new OverlayHost();
    const onEscapeTop = vi.fn(() => host.closeOverlay("top"));
    host.openOverlay({ id: "bottom", kind: "settings" });
    host.openOverlay({ id: "top", kind: "theme-picker", onEscape: onEscapeTop });

    const other = document.createElement("input");
    document.body.appendChild(other);
    other.focus();

    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(onEscapeTop).toHaveBeenCalledTimes(1);
    expect(host.getOverlays().map((e) => e.id)).toEqual(["bottom"]);
    expect(document.activeElement).toBe(other);

    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(host.getOverlays()).toEqual([]);
    expect(document.activeElement).toBe(trigger);
    host.dispose();
  });

  it("lets an open nested SDK popup consume Escape before closing the top overlay", () => {
    const host = new OverlayHost();
    const onOverlayEscape = vi.fn(() => host.closeOverlay("settings"));
    host.openOverlay({
      id: "settings",
      kind: "settings",
      onEscape: onOverlayEscape,
    });
    const trigger = document.createElement("button");
    trigger.textContent = "Open picker";
    document.body.appendChild(trigger);
    trigger.focus();
    const onPopoverOpenChange = vi.fn();
    const popover = mountVanillaPopover({
      triggerEl: trigger,
      open: false,
      onOpenChange: onPopoverOpenChange,
    });
    popover.setOpen(true);
    expect(
      document.querySelector('[role="dialog"][data-open]'),
    ).not.toBeNull();

    const event = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(event);

    expect(onPopoverOpenChange).toHaveBeenCalledWith(
      false,
      expect.objectContaining({ reason: "escape-key" }),
    );
    expect(onOverlayEscape).not.toHaveBeenCalled();
    expect(host.getOverlays().map((entry) => entry.id)).toEqual(["settings"]);

    // The same guard forwards a window-dispatched Escape to the nested popup.
    onPopoverOpenChange.mockClear();
    popover.setOpen(true);
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(onPopoverOpenChange).toHaveBeenCalledWith(
      false,
      expect.objectContaining({ reason: "escape-key" }),
    );
    expect(onOverlayEscape).not.toHaveBeenCalled();
    expect(host.getOverlays().map((entry) => entry.id)).toEqual(["settings"]);

    popover.destroy();
    host.dispose();
  });

  it("closes a modal-only settings overlay once and restores focus once", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "Open settings";
    document.body.appendChild(trigger);
    trigger.focus();
    const focusSpy = vi.spyOn(trigger, "focus");

    const host = new OverlayHost();
    const handle = mountSettingsModal({ store: useSettingsModalStore });
    const unsubscribe = useSettingsModalStore.subscribe((state, previous) => {
      if (state.isOpen === previous.isOpen) return;
      if (state.isOpen) {
        host.openOverlay({
          id: "settings",
          kind: "settings",
          onEscape: () => useSettingsModalStore.getState().close(),
        });
      } else {
        host.closeOverlay("settings");
      }
    });
    useSettingsModalStore.getState().open();
    expect(host.getTopOverlay()?.id).toBe("settings");
    expect(
      document.querySelector('[role="dialog"][aria-label="Settings"]'),
    ).not.toBeNull();
    const other = document.createElement("input");
    document.body.appendChild(other);
    other.focus();

    other.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );

    expect(useSettingsModalStore.getState().isOpen).toBe(false);
    expect(host.getOverlays()).toEqual([]);
    expect(document.querySelector('[role="dialog"][aria-label="Settings"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(focusSpy).toHaveBeenCalledTimes(1);

    focusSpy.mockRestore();
    unsubscribe();
    handle.destroy();
    host.dispose();
  });

  it("resets ephemeral overlay, notice, recovery modal, recovery toast, zoom, and indexing HUDs across vault switch", () => {
    vi.useFakeTimers();
    const root = document.createElement("div");
    document.body.appendChild(root);
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    trigger.focus();

    const vault = makeVaultSource();
    const onOpenRecovered = vi.fn();
    const host = new OverlayHost(root);
    host.registerResetHandler(() => useVaultModalStore.getState().reset());
    host.connectVaultHuds({
      vault,
      onOpenRecovered,
      zoomSource: {
        getZoomIndicator: () => useSettingsModalStore.getState().zoomIndicator,
        subscribe: (listener) => useSettingsModalStore.subscribe(listener),
        reset: () =>
          useSettingsModalStore.setState({
            zoomIndicator: { label: null, visible: false },
          }),
      },
    });

    // Open overlay, recovery modal, notices, recovery toast, zoom indicator, indexing toast
    host.openOverlay({ id: "file-recovery", kind: "file-recovery" });
    useVaultModalStore.getState().openRecovery("notes/old.md");
    host.notices.show({ id: "host-keep", message: "Global alert", scope: "host" });
    host.notices.show({ id: "vault-drop", message: "Saved note", scope: "vault" });
    host.notices.showRecoveryRestored("notes/restored.md");
    useSettingsModalStore.setState({
      zoomIndicator: { label: "130%", visible: true },
    });
    vault.emit({
      isIndexing: true,
      progress: { total: 10, indexed: 4, percentage: 40, phase: "body" },
      settleEpoch: 0,
    });

    expect(root.querySelector("[data-basalt-indexing-toast]")).not.toBeNull();
    expect(root.querySelector('[data-testid="zoom-indicator-pill"]')?.textContent).toBe("130%");
    expect(root.querySelector("[data-basalt-recovery-toast]")?.textContent).toContain("restored.md restored");
    expect(root.querySelector('[data-notice-id="vault-drop"]')).not.toBeNull();
    expect(root.querySelector('[data-notice-id="host-keep"]')).not.toBeNull();

    // Open action works on recovery toast before switch
    const openBtn = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Open restored note"]',
    );
    expect(openBtn).not.toBeNull();
    openBtn!.click();
    expect(onOpenRecovered).toHaveBeenCalledWith("notes/restored.md");

    // Re-show recovery toast then switch vault
    host.notices.showRecoveryRestored("notes/again.md");
    host.resetForVaultSwitch();

    expect(host.getOverlays()).toEqual([]);
    expect(useVaultModalStore.getState().isRecoveryOpen).toBe(false);
    expect(useVaultModalStore.getState().recoveryPath).toBeNull();
    expect(host.notices.recoveredPath.get()).toBeNull();
    expect(root.querySelector("[data-basalt-recovery-toast]")).toBeNull();
    expect(root.querySelector('[data-testid="zoom-indicator-pill"]')).toBeNull();
    expect(root.querySelector("[data-basalt-indexing-toast]")).toBeNull();
    expect(root.querySelector('[data-notice-id="vault-drop"]')).toBeNull();
    expect(root.querySelector('[data-notice-id="host-keep"]')).not.toBeNull();

    host.dispose();
    expect(root.querySelector("[data-basalt-notice-stack]")).toBeNull();
  });

  it("owns isolated keymap scopes and ref-counted modal context for every overlay kind", () => {
    const keymap = createKeybindingService({
      commands: createCommandService(),
    });
    const background = vi.fn();
    keymap.registerAction("background", background);
    keymap.register({ key: "CmdOrCtrl+P", action: "background" });
    const host = new OverlayHost(null, { keymap });
    const kinds: OverlayKind[] = [
      "command-palette",
      "search",
      "quick-switcher",
      "settings",
      "export",
      "template-picker",
      "create-task",
      "paste-as",
      "composer",
      "theme-picker",
      "file-recovery",
      "lightbox",
      "delete-confirm",
      "plugin-modal",
      "plugin-prompt",
      "plugin-notice",
    ];
    try {
      for (const kind of kinds) {
        const id = `overlay:${kind}`;
        host.openOverlay({ id, kind });
        expect(keymap.getContext().modalOpen).toBe(true);
        expect(keymap.getScopeManager().currentScope().name).toBe(
          `overlay:${kind}`,
        );
        expect(keymap.getScopeManager().currentScope().isolate).toBe(true);
        const shortcut = new KeyboardEvent("keydown", {
          key: "p",
          metaKey: true,
          bubbles: true,
          cancelable: true,
        });
        expect(keymap.handleKeydown(shortcut)).toBe(false);
        expect(background).not.toHaveBeenCalled();
        const escape = new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        });
        expect(keymap.handleKeydown(escape)).toBe(true);
        expect(host.getOverlays()).toEqual([]);
        expect(keymap.getContext().modalOpen).toBe(false);
        expect(keymap.getScopeManager().currentScope().name).toBe("root");
      }
    } finally {
      host.dispose();
      keymap.dispose();
    }
  });

  it("keeps sibling modal context and scope isolation until the last overlay closes", () => {
    const keymap = createKeybindingService({
      commands: createCommandService(),
    });
    const host = new OverlayHost(null, { keymap });
    try {
      host.openOverlay({ id: "settings", kind: "settings" });
      host.openOverlay({ id: "search", kind: "search" });
      expect(keymap.getContext().modalOpen).toBe(true);
      host.closeOverlay("settings");
      expect(keymap.getContext().modalOpen).toBe(true);
      expect(keymap.getScopeManager().currentScope().name).toBe(
        "overlay:search",
      );

      // Escape closes the remaining sibling before the modal context clears.
      const escape = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });
      expect(keymap.handleKeydown(escape)).toBe(true);
      expect(host.getOverlays()).toEqual([]);
      expect(keymap.getContext().modalOpen).toBe(false);
    } finally {
      host.dispose();
      keymap.dispose();
    }
  });
});
