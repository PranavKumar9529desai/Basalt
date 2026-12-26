/**
 * Portaled, viewport-clamped floating listbox shared by Bases inline
 * comboboxes. Option listeners live in a per-render store disposed on every
 * option update.
 */
import { createIconSvg, type IconName } from "@workspace/icons";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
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

const VIEWPORT_MARGIN = 8;
const MIN_WIDTH = 160;
const MAX_HEIGHT = 224;
const LISTBOX_CLASS =
  "fixed z-[100] overflow-auto rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)]";

export function mountFloatingListbox(
  options: MountFloatingListboxOptions,
): FloatingListboxHandle {
  const disposables = new DisposableStore();
  const id =
    options.id ?? `bases-listbox-${Math.random().toString(36).slice(2)}`;
  const element = document.createElement("div");
  element.id = id;
  element.setAttribute("role", "listbox");
  element.setAttribute("aria-label", options.ariaLabel);
  element.className = LISTBOX_CLASS;
  element.style.position = "fixed";
  element.hidden = true;
  document.body.appendChild(element);
  if (options.ariaTarget) {
    options.ariaTarget.setAttribute("aria-controls", id);
    options.ariaTarget.setAttribute("aria-expanded", "false");
  }

  let open = false;
  let activeIndex = -1;
  let optionList: readonly FloatingListboxOption[] = [];
  let emptyMessage: string | undefined;
  let renderStore: DisposableStore | null = null;
  let destroyed = false;

  const hasContent = (): boolean =>
    optionList.length > 0 || Boolean(emptyMessage);

  const syncAria = () => {
    const visible = open && hasContent();
    if (options.ariaTarget) {
      options.ariaTarget.setAttribute("aria-expanded", String(visible));
    }
    element.hidden = !visible;
  };

  const position = () => {
    const rect = options.anchor.getBoundingClientRect();
    const viewportWidth = window.innerWidth || 1024;
    const viewportHeight = window.innerHeight || 768;
    const width = Math.min(
      Math.max(rect.width, MIN_WIDTH),
      Math.max(MIN_WIDTH, viewportWidth - VIEWPORT_MARGIN * 2),
    );
    const left = Math.min(
      Math.max(rect.left, VIEWPORT_MARGIN),
      Math.max(VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN),
    );
    const spaceBelow = viewportHeight - rect.bottom - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - VIEWPORT_MARGIN;
    const placeAbove = spaceBelow < 160 && spaceAbove > spaceBelow;
    const available = Math.max(96, placeAbove ? spaceAbove : spaceBelow);
    element.style.position = "fixed";
    element.style.left = `${Math.round(left)}px`;
    element.style.width = `${Math.round(width)}px`;
    element.style.maxHeight = `${Math.round(Math.min(MAX_HEIGHT, available))}px`;
    if (placeAbove) {
      element.style.top = "auto";
      element.style.bottom = `${Math.round(viewportHeight - rect.top + 4)}px`;
    } else {
      element.style.bottom = "auto";
      element.style.top = `${Math.round(rect.bottom + 4)}px`;
    }
  };

  const render = () => {
    renderStore?.dispose();
    renderStore = new DisposableStore();
    element.replaceChildren();
    if (optionList.length === 0) {
      if (emptyMessage) {
        const empty = document.createElement("div");
        empty.className =
          "px-2 py-1.5 sat-type-compact text-[var(--sat-text-muted)]";
        empty.setAttribute("role", "status");
        empty.textContent = emptyMessage;
        element.appendChild(empty);
      }
      syncAria();
      return;
    }
    optionList.forEach((option, index) => {
      const active = index === activeIndex;
      const button = mountVanillaButton({
        type: "button",
        className: active
          ? "flex w-full cursor-pointer items-center gap-1.5 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-2 py-1 text-left sat-type-compact text-[var(--sat-text-primary)]"
          : "flex w-full cursor-pointer items-center gap-1.5 rounded-[var(--sat-radius-sm)] px-2 py-1 text-left sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)]",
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
      element.appendChild(btn);
    });
    if (open) position();
    syncAria();
  };

  const setOpen = (next: boolean) => {
    if (destroyed || open === next) {
      if (next) position();
      syncAria();
      return;
    }
    open = next;
    if (next) position();
    syncAria();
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

  const dismissOutside = (event: Event) => {
    if (!open) return;
    const target = event.target instanceof Node ? event.target : null;
    if (
      target &&
      (element.contains(target) || options.anchor.contains(target))
    ) {
      return;
    }
    setOpen(false);
  };
  disposables.addEventListener(document, "pointerdown", dismissOutside, true);
  disposables.addEventListener(document, "click", dismissOutside, true);
  disposables.addEventListener(window, "resize", () => {
    if (open) position();
  });
  disposables.addEventListener(
    window,
    "scroll",
    () => {
      if (open) position();
    },
    true,
  );

  return {
    element,
    id,
    setOpen,
    isOpen: () => !destroyed && open && hasContent(),
    setOptions(next, nextEmptyMessage) {
      if (destroyed) return;
      optionList = [...next];
      emptyMessage = nextEmptyMessage;
      if (activeIndex >= optionList.length) activeIndex = -1;
      render();
    },
    getOptions: () => optionList,
    getActiveOption: () =>
      activeIndex >= 0 ? optionList[activeIndex] : undefined,
    setActiveIndex,
    position,
    contains: (target) =>
      Boolean(
        target &&
          (element.contains(target) ||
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
        const wasOpen = open && hasContent();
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
      disposables.dispose();
      element.remove();
    },
  };
}
