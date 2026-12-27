/**
 * Portaled, viewport-clamped floating listbox shared by Bases inline
 * comboboxes, backed by `@workspace/ui`'s `mountVanillaPopover` primitive.
 * Option listeners live in a per-render store disposed on every option update.
 */
import { createIconSvg, type IconName } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaPopover,
  type VanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";

export interface FloatingListboxOption {
  readonly value: string;
  readonly label: string;
  readonly icon?: IconName;
}

export interface FloatingListboxKeyHandlers {
  readonly onEnter?: (option: FloatingListboxOption | undefined) => void;
  readonly onEscape?: (wasOpen: boolean) => void;
  readonly onTab?: (direction: 1 | -1) => void;
}

export interface MountFloatingListboxOptions {
  readonly anchor: HTMLElement;
  readonly ariaLabel: string;
  readonly ariaTarget?: HTMLElement;
  readonly container?: HTMLElement;
  readonly id?: string;
  readonly onPick: (option: FloatingListboxOption, index: number) => void;
}

export interface FloatingListboxHandle {
  readonly element: HTMLDivElement;
  readonly id: string;
  setOpen(open: boolean): void;
  isOpen(): boolean;
  setOptions(
    options: readonly FloatingListboxOption[],
    emptyMessage?: string,
  ): void;
  getOptions(): readonly FloatingListboxOption[];
  getActiveOption(): FloatingListboxOption | undefined;
  setActiveIndex(index: number): void;
  position(): void;
  contains(target: Node | null): boolean;
  handleKeyDown(
    event: KeyboardEvent,
    handlers?: FloatingListboxKeyHandlers,
  ): boolean;
  destroy(): void;
}

const LISTBOX_CLASS =
  "z-[100] max-h-56 min-w-40 overflow-auto rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden";

export function mountFloatingListbox(
  options: MountFloatingListboxOptions,
): FloatingListboxHandle {
  const id =
    options.id ?? `bases-listbox-${Math.random().toString(36).slice(2)}`;
  const fallbackEl = document.createElement("div");
  if (options.ariaTarget) {
    options.ariaTarget.setAttribute("aria-controls", id);
    options.ariaTarget.setAttribute("aria-expanded", "false");
  }

  let open = false;
  let activeIndex = -1;
  let optionList: readonly FloatingListboxOption[] = [];
  let emptyMessage: string | undefined;
  let renderStore: DisposableStore | null = null;
  let contentEl: HTMLDivElement | null = null;
  let destroyed = false;
  let popover: VanillaPopover | null = null;

  const hasContent = (): boolean =>
    optionList.length > 0 || Boolean(emptyMessage);

  const shouldShow = (): boolean => !destroyed && open && hasContent();

  const syncAria = () => {
    if (options.ariaTarget) {
      options.ariaTarget.setAttribute("aria-expanded", String(shouldShow()));
    }
  };

  const render = () => {
    renderStore?.dispose();
    renderStore = new DisposableStore();
    if (!contentEl) {
      syncAria();
      return;
    }
    const target = contentEl;
    target.replaceChildren();
    if (optionList.length === 0) {
      if (emptyMessage) {
        const empty = document.createElement("div");
        empty.className =
          "px-2 py-1.5 sat-type-compact text-[var(--sat-text-muted)]";
        empty.setAttribute("role", "status");
        empty.textContent = emptyMessage;
        target.appendChild(empty);
      }
      syncAria();
      return;
    }
    optionList.forEach((option, index) => {
      const active = index === activeIndex;
      const button = mountVanillaButton({
        type: "button",
        className: active
          ? "flex w-full cursor-pointer items-center gap-1.5 rounded-[var(--sat-radius-sm)] bg-[var(--sat-wash-active)] px-2 py-1 text-left sat-type-compact text-[var(--sat-text-primary)]"
          : "flex w-full cursor-pointer items-center gap-1.5 rounded-[var(--sat-radius-sm)] px-2 py-1 text-left sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-wash-hover)]",
        attributes: {
          role: "option",
          "aria-selected": active,
        },
        onClick: () => options.onPick(option, index),
      });
      const btn = button.element;
      if (option.icon) {
        const icon = createIconSvg(option.icon, {
          size: 12,
          className: "shrink-0 text-[var(--sat-text-muted)]",
        });
        if (icon) btn.appendChild(icon);
      }
      const label = document.createElement("span");
      label.className = "truncate";
      label.textContent = option.label;
      btn.appendChild(label);
      renderStore?.add(() => button.destroy());
      renderStore?.addEventListener(btn, "pointerdown", (event) =>
        event.preventDefault(),
      );
      renderStore?.addEventListener(btn, "click", (event) =>
        event.stopPropagation(),
      );
      target.appendChild(btn);
    });
    syncAria();
  };

  const syncPopover = () => {
    const visible = shouldShow();
    popover?.setOpen(visible);
    if (visible && contentEl) {
      const width = Math.max(options.anchor.getBoundingClientRect().width, 160);
      contentEl.style.minWidth = `${Math.round(width)}px`;
    }
    syncAria();
  };

  popover = mountVanillaPopover({
    triggerEl: options.anchor,
    ariaLabel: options.ariaLabel,
    open: false,
    side: "bottom",
    align: "start",
    sideOffset: 4,
    collisionPadding: 8,
    initialFocus: "none",
    finalFocus: "none",
    dismissible: true,
    container: options.container,
    className: LISTBOX_CLASS,
    contentAttributes: {
      id,
      role: "listbox",
      "aria-label": options.ariaLabel,
    },
    onOpenChange: (nextOpen) => {
      if (destroyed || nextOpen === open) return;
      open = nextOpen;
      syncPopover();
    },
    onContentChange: (content) => {
      contentEl = content;
      if (content) {
        const width = Math.max(options.anchor.getBoundingClientRect().width, 160);
        content.style.minWidth = `${Math.round(width)}px`;
      }
      render();
    },
  });

  const setOpen = (next: boolean) => {
    if (destroyed) return;
    open = next;
    syncPopover();
  };

  const setActiveIndex = (index: number) => {
    const next =
      index < 0 || index >= optionList.length
        ? optionList.length === 0
          ? -1
          : index < 0
            ? -1
            : optionList.length - 1
        : index;
    if (next === activeIndex) return;
    activeIndex = next;
    render();
  };

  return {
    get element() {
      return contentEl ?? fallbackEl;
    },
    id,
    setOpen,
    isOpen: () => shouldShow(),
    setOptions(next, nextEmptyMessage) {
      if (destroyed) return;
      optionList = [...next];
      emptyMessage = nextEmptyMessage;
      if (activeIndex >= optionList.length) activeIndex = -1;
      syncPopover();
      render();
    },
    getOptions: () => optionList,
    getActiveOption: () =>
      activeIndex >= 0 ? optionList[activeIndex] : undefined,
    setActiveIndex,
    position: () => syncPopover(),
    contains: (target) =>
      Boolean(
        target &&
          (contentEl?.contains(target) ||
            options.anchor.contains(target) ||
            options.ariaTarget?.contains(target)),
      ),
    handleKeyDown(event, handlers = {}) {
      const key = event.key;
      if (key === "ArrowDown" || key === "ArrowUp") {
        if (optionList.length === 0) return false;
        event.preventDefault();
        if (!open) setOpen(true);
        const delta = key === "ArrowDown" ? 1 : -1;
        const next =
          activeIndex < 0
            ? delta > 0
              ? 0
              : optionList.length - 1
            : (activeIndex + delta + optionList.length) % optionList.length;
        setActiveIndex(next);
        return true;
      }
      if (key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        handlers.onEnter?.(
          activeIndex >= 0 ? optionList[activeIndex] : undefined,
        );
        return true;
      }
      if (key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        const wasOpen = shouldShow();
        setOpen(false);
        handlers.onEscape?.(wasOpen);
        return true;
      }
      if (key === "Tab" && handlers.onTab) {
        event.preventDefault();
        event.stopPropagation();
        handlers.onTab(event.shiftKey ? -1 : 1);
        return true;
      }
      return false;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      open = false;
      renderStore?.dispose();
      renderStore = null;
      popover?.destroy();
      popover = null;
      contentEl = null;
    },
  };
}
