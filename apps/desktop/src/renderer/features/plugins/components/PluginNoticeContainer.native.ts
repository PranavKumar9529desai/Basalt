import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";

import { createPluginsStore, type PluginsStore } from "../store";

export interface PluginNoticeContainerOptions {
  container?: HTMLElement;
  store?: PluginsStore;
}

export interface PluginNoticeContainerHandle {
  destroy(): void;
}

const NOTICE_BUTTON_CLASS =
  "pointer-events-auto h-auto cursor-pointer justify-start rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] px-3.5 py-2 text-left sat-type-compact font-medium text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-lg)] transition-colors select-none hover:border-[var(--sat-accent-primary)] hover:bg-[var(--sat-wash-hover)]";

/**
 * Native Obsidian-parity plugin notice stack (ADR-0151): transient top-right
 * toasts backed by the plugins store, removed on click.
 */
export function mountPluginNoticeContainer(
  options: PluginNoticeContainerOptions = {},
): PluginNoticeContainerHandle {
  const store = options.store ?? createPluginsStore();
  let destroyed = false;
  let root: HTMLOutputElement | null = null;
  let buttons: Array<VanillaControl<VanillaButtonOptions>> = [];
  let container: HTMLElement | undefined = options.container;

  const teardown = (): void => {
    for (const button of buttons) button.destroy();
    buttons = [];
    root?.remove();
    root = null;
  };

  const render = (): void => {
    if (destroyed) return;
    const notices = store.getState().notices;
    if (notices.length === 0) {
      teardown();
      return;
    }
    const target = container ?? document.body;
    if (!root) {
      root = document.createElement("output");
      root.setAttribute("aria-live", "polite");
      root.className =
        "fixed top-4 right-4 z-50 flex flex-col gap-2 pointer-events-none";
    }
    if (root.parentElement !== target) target.appendChild(root);
    for (const button of buttons) button.destroy();
    buttons = [];
    root.replaceChildren();
    for (const notice of notices) {
      const button = mountVanillaButton({
        type: "button",
        className: NOTICE_BUTTON_CLASS,
        onClick: () => store.getState().removeNotice(notice.id),
      });
      button.element.textContent = notice.message;
      buttons.push(button);
      root.appendChild(button.element);
    }
  };

  const unsubscribe = store.subscribe(render);
  render();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      teardown();
    },
  };
}
