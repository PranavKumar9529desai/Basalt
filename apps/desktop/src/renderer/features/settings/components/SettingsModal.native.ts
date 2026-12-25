import { commandDeclaration, COMMANDS } from "@workspace/commands/pure";
import { createIconSvg } from "@workspace/icons";
import {
  ContextKey,
  createCommandContributionHost,
  createCommandDeclarationServices,
  featureOwnerId,
  type KeybindingService,
} from "@workspace/keybindings/pure";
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

import { useSettingsModalStore } from "../store";
import type { EndpointTables } from "@workspace/platform";
import { mountSettingsContent } from "./SettingsContent.native";
import { mountSettingsNav } from "./SettingsNav.native";

export interface MountSettingsModalOptions {
  keymap?: KeybindingService;
  getEndpoints?: () => EndpointTables | null;
}

export interface SettingsModalHandle {
  destroy(): void;
}

export function mountSettingsModal(
  options: MountSettingsModalOptions = {},
): SettingsModalHandle {
  const keymap = options.keymap;
  const store = useSettingsModalStore;
  let destroyed = false;
  let open = false;
  let previousFocus: HTMLElement | null = null;
  let navHandle: { destroy(): void } | null = null;
  let contentHandle: { destroy(): void } | null = null;
  let closeButton: VanillaControl<VanillaButtonOptions> | null = null;
  let scope: ReturnType<KeybindingService["pushScope"]> | null = null;
  let contribution: { dispose(): void } | null = null;
  let contributions: { dispose(): void } | null = null;
  let modalContextSet = false;

  const captureFocus = (): void => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== document.documentElement
    ) {
      previousFocus = active;
    }
  };

  const restoreFocus = (): void => {
    const target = previousFocus;
    previousFocus = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  };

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
    navHandle = mountSettingsNav(content);
    contentHandle = mountSettingsContent(content, {
      keymap,
      getEndpoints: options.getEndpoints,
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

  const registerScope = (): void => {
    if (!keymap || scope) return;
    keymap.setContext(ContextKey.ModalOpen, true);
    modalContextSet = true;
    const modalScope = keymap.pushScope(undefined, "SettingsModal", true);
    modalScope.register("Escape", () => {
      store.getState().close();
      return true;
    });
    scope = modalScope;
    const host = createCommandContributionHost({
      services: createCommandDeclarationServices(
        keymap.getCommandService(),
        keymap,
      ),
    });
    contributions = host;
    contribution = host.apply(
      featureOwnerId("settings"),
      [
        commandDeclaration("modal:close", {
          available: () => true,
          defaultBindings: [{ key: "Escape", when: "modalOpen" }],
          action: () => store.getState().close(),
        }),
      ],
      { manifest: COMMANDS.filter((entry) => entry.id === "modal:close") },
    );
  };

  const unregisterScope = (): void => {
    if (!keymap) return;
    contribution?.dispose();
    contribution = null;
    contributions?.dispose();
    contributions = null;
    if (scope) {
      keymap.popScope(scope);
      scope = null;
    }
    if (modalContextSet) {
      keymap.setContext(ContextKey.ModalOpen, false);
      modalContextSet = false;
    }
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
    if (nextOpen) {
      captureFocus();
      open = true;
      dialog.setOpen(true);
      registerScope();
    } else {
      open = false;
      dialog.setOpen(false);
      unregisterScope();
      restoreFocus();
    }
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
      unregisterScope();
      dialog.destroy();
      teardownContent();
      if (open) {
        open = false;
        restoreFocus();
      }
    },
  };
}
