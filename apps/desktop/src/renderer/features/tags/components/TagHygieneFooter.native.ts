/**
 * Native Tags hygiene footer (ADR-0151): untagged scope button, "Used once"
 * singleton toggle, and total tag count. Uses vanilla button/toggle mounts.
 */
import {
  mountVanillaButton,
  mountVanillaToggle,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";

export interface TagHygieneFooterState {
  readonly untaggedCount: number;
  readonly singletonsCount: number;
  readonly totalTagsCount: number;
  readonly singletonOnly: boolean;
}

export interface TagHygieneFooterCallbacks {
  onOpenUntagged(): void;
  onToggleSingletonOnly(): void;
}

export interface TagHygieneFooterHandle {
  readonly element: HTMLDivElement;
  sync(state: TagHygieneFooterState): void;
  destroy(): void;
}

export function mountTagHygieneFooter(
  containerEl: HTMLElement,
  initialState: TagHygieneFooterState,
  callbacks: TagHygieneFooterCallbacks,
): TagHygieneFooterHandle {
  const element = document.createElement("div");
  element.className =
    "flex shrink-0 items-center gap-2 px-2.5 pb-1 pt-1 mb-[calc(var(--sat-chrome-status-bar-height)+4px)] sat-type-label text-[var(--sat-text-faint)]";
  containerEl.appendChild(element);

  let store = new DisposableStore();
  let state = initialState;
  let disposed = false;

  const clear = (): void => {
    store.dispose();
    store = new DisposableStore();
    element.replaceChildren();
  };

  const render = (): void => {
    if (disposed) return;
    clear();
    if (state.untaggedCount > 0) {
      const button = mountVanillaButton({
        type: "button",
        className:
          "inline-flex h-5 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-0.5 sat-type-label font-normal text-[var(--sat-text-faint)] hover:bg-transparent hover:text-[var(--sat-text-primary)]",
        onClick: () => {
          if (!disposed) callbacks.onOpenUntagged();
        },
      });
      store.add(() => button.destroy());
      const label = document.createTextNode("Untagged");
      const count = document.createElement("span");
      count.className = "tabular-nums text-[var(--sat-text-muted)]";
      count.textContent = String(state.untaggedCount);
      button.element.append(label, count);
      element.appendChild(button.element);
    }
    if (state.untaggedCount > 0 && state.singletonsCount > 0) {
      const dot = document.createElement("span");
      dot.setAttribute("aria-hidden", "true");
      dot.textContent = "·";
      element.appendChild(dot);
    }
    if (state.singletonsCount > 0) {
      const toggle = mountVanillaToggle({
        ariaLabel: "Used once",
        pressed: state.singletonOnly,
        className: `inline-flex h-5 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] border border-transparent px-0.5 sat-type-label font-normal hover:bg-transparent ${
          state.singletonOnly
            ? "text-[var(--sat-accent-primary)] hover:text-[var(--sat-accent-primary)]"
            : "text-[var(--sat-text-faint)] hover:text-[var(--sat-text-primary)]"
        }`,
        onPressedChange: () => {
          if (!disposed) callbacks.onToggleSingletonOnly();
        },
      });
      store.add(() => toggle.destroy());
      const label = document.createTextNode("Used once");
      const count = document.createElement("span");
      count.className = "tabular-nums text-[var(--sat-text-muted)]";
      count.textContent = String(state.singletonsCount);
      (toggle.element as HTMLElement).append(label, count);
      element.appendChild(toggle.element);
    }
    const total = document.createElement("span");
    total.className = "ml-auto tabular-nums text-[var(--sat-text-muted)]";
    total.textContent = `${state.totalTagsCount} tags`;
    element.appendChild(total);
  };

  render();

  return {
    element,
    sync(next) {
      if (disposed) return;
      const changed =
        next.untaggedCount !== state.untaggedCount ||
        next.singletonsCount !== state.singletonsCount ||
        next.totalTagsCount !== state.totalTagsCount ||
        next.singletonOnly !== state.singletonOnly;
      state = next;
      if (changed) render();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      clear();
      element.remove();
    },
  };
}
