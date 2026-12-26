import {
  mountVanillaButton,
  mountVanillaDialog,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaDialog,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DIALOG_CONTENT_CLASS, DIALOG_OVERLAY_CLASS } from "@workspace/ui/lib/dialogClasses";
import { cn } from "@workspace/ui/lib/utils";

import { createPluginsStore, type PluginsStore } from "../store";
import type { PluginModalPayload } from "../types";

export interface PluginModalDialogHandle {
  destroy(): void;
}

export interface PluginModalDialogOptions {
  store?: PluginsStore;
}

const MODAL_CONTENT_CLASS = cn(
  DIALOG_CONTENT_CLASS,
  "sm:max-w-[400px] bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)]",
);

const PRIMARY_BUTTON_CLASS =
  "inline-flex h-[30px] min-w-0 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border border-transparent bg-[var(--sat-accent-fill)] px-3 sat-type-body text-[var(--sat-text-on-accent)] outline-hidden hover:brightness-110";

/**
 * Native plugin modal dialog (ADR-0151): surfaces `ui::show_modal` payloads
 * through the vanilla dialog primitive with an OK footer action.
 */
export function mountPluginModalDialog(
  options: PluginModalDialogOptions = {},
): PluginModalDialogHandle {
  const store = options.store ?? createPluginsStore();
  let destroyed = false;
  let dialog: VanillaDialog | null = null;
  let renderedModal: PluginModalPayload | null = null;
  let okButton: VanillaControl<VanillaButtonOptions> | null = null;

  const teardown = (): void => {
    okButton?.destroy();
    okButton = null;
    dialog?.destroy();
    dialog = null;
    renderedModal = null;
  };

  const sync = (): void => {
    if (destroyed) return;
    const modal = store.getState().activeModal;
    if (!modal) {
      teardown();
      return;
    }
    if (dialog && renderedModal === modal) return;
    teardown();
    renderedModal = modal;
    dialog = mountVanillaDialog({
      open: true,
      modal: true,
      className: MODAL_CONTENT_CLASS,
      overlayClassName: DIALOG_OVERLAY_CLASS,
      contentAttributes: {
        "data-slot": "dialog-content",
        "aria-label": modal.title,
      },
      overlayAttributes: { "data-slot": "dialog-backdrop" },
      onOpenChange: (open) => {
        if (!open) store.getState().closeModal();
      },
      onContentChange: (content) => {
        if (!content) return;
        content.replaceChildren();
        const header = document.createElement("div");
        header.setAttribute("data-slot", "dialog-header");
        header.className = "gap-2 flex flex-col";
        const title = document.createElement("h2");
        title.setAttribute("data-slot", "dialog-title");
        title.className = "sat-type-title leading-none font-medium";
        title.textContent = modal.title;
        header.appendChild(title);
        const body = document.createElement("div");
        body.className =
          "py-2 sat-type-compact text-[var(--sat-text-secondary)] whitespace-pre-wrap leading-relaxed max-h-[60vh] overflow-y-auto";
        body.textContent = modal.body;
        const footer = document.createElement("div");
        footer.setAttribute("data-slot", "dialog-footer");
        footer.className = "mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end";
        const ok = mountVanillaButton({
          type: "button",
          className: PRIMARY_BUTTON_CLASS,
          onClick: () => store.getState().closeModal(),
        });
        ok.element.textContent = "OK";
        okButton = ok;
        footer.appendChild(ok.element);
        content.append(header, body, footer);
      },
    });
  };

  const unsubscribe = store.subscribe(sync);
  sync();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      teardown();
    },
  };
}
