import { createIconSvg } from "@workspace/icons";
import type { KeybindingService } from "@workspace/keybindings/pure";
import {
  mountVanillaButton,
  mountVanillaDialog,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaDialog,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  DIALOG_CONTENT_CLASS,
  DIALOG_OVERLAY_CLASS,
} from "@workspace/ui/lib/dialogClasses";
import { cn } from "@workspace/ui/lib/utils";

import {
  createSettingsModalStore,
  type SettingsModalController,
} from "../store";
import type { EndpointTables } from "@workspace/platform";
import {
  createSettingsDataStore,
  type SettingsDataStore,
} from "../lib/settings-data";
import {
  createSettingsRegistry,
  type SettingsRegistry,
} from "../lib/registry";
import { mountSettingsContent } from "./SettingsContent.native";
import { mountSettingsNav } from "./SettingsNav.native";

export interface MountSettingsModalOptions {
  keymap?: KeybindingService;
  getEndpoints?: () => EndpointTables | null;
  store?: SettingsModalController;
  settingsData?: SettingsDataStore;
  registry?: SettingsRegistry;
}

export interface SettingsModalHandle {
  destroy(): void;
}

export function mountSettingsModal(
  options: MountSettingsModalOptions = {},
): SettingsModalHandle {
  const keymap = options.keymap;
  const store = options.store ?? createSettingsModalStore();
  const ownedSettingsData = options.settingsData
    ? null
    : createSettingsDataStore();
  const settingsData = options.settingsData ?? ownedSettingsData!;
  const ownedRegistry = options.registry ? null : createSettingsRegistry();
  const registry = options.registry ?? ownedRegistry!;
  let destroyed = false;
  let open = false;
  let navHandle: { destroy(): void } | null = null;
  let contentHandle: { destroy(): void } | null = null;
  let closeButton: VanillaControl<VanillaButtonOptions> | null = null;

  const teardownContent = (): void => {
    const button = closeButton;
    closeButton = null;
    if (button) {
      button.destroy();
      button.element.remove();
    }
    contentHandle?.destroy();
    contentHandle = null;
    navHandle?.destroy();
    navHandle = null;
  };

  const mountContent = (content: HTMLDivElement): void => {
    teardownContent();
    navHandle = mountSettingsNav(content, {
      store,
      settingsData,
      registry,
    });
    contentHandle = mountSettingsContent(content, {
      keymap,
      getEndpoints: options.getEndpoints,
      store,
      settingsData,
      registry,
    });
    const button = mountVanillaButton({
      type: "button",
      ariaLabel: "Close settings",
      className:
        "absolute right-3.5 top-3.5 z-10 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)]",
      onClick: () => store.getState().close(),
    });
    const icon = createIconSvg("x", { size: 16 });
    if (icon) button.element.appendChild(icon);
    closeButton = button;
    content.appendChild(button.element);
  };

  const dialog: VanillaDialog = mountVanillaDialog({
    open: false,
    modal: true,
    className: cn(
      DIALOG_CONTENT_CLASS,
      "flex h-[85vh] w-[85vw] min-h-[480px] min-w-[720px] max-h-[85vh] max-w-[1100px] overflow-hidden rounded-xl border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-0 shadow-[var(--sat-shadow-md)] sm:max-w-none",
    ),
    overlayClassName: cn(
      DIALOG_OVERLAY_CLASS,
      "bg-[var(--sat-overlay-scrim)]",
    ),
    contentAttributes: { "aria-label": "Settings" },
    // OverlayHost owns return focus for host overlays; the dialog skips its
    // own capture/restore.
    finalFocus: "none",
    onOpenChange: (nextOpen) => {
      if (!nextOpen) store.getState().close();
    },
    onContentChange: (content) => {
      if (content) mountContent(content);
      else teardownContent();
    },
  });

  const syncOpen = (nextOpen: boolean): void => {
    if (destroyed || nextOpen === open) return;
    open = nextOpen;
    dialog.setOpen(nextOpen);
  };

  const unsubscribe = store.subscribe((state, previous) => {
    if (state.isOpen !== previous.isOpen) syncOpen(state.isOpen);
  });
  syncOpen(store.getState().isOpen);

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      dialog.destroy();
      teardownContent();
      open = false;
      if (!options.store) store.dispose();
      if (ownedSettingsData) ownedSettingsData.dispose();
      if (ownedRegistry) ownedRegistry.dispose();
    },
  };
}
