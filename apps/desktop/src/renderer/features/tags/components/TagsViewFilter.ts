/**
 * Native filter field for the Tags pane toolbar (ADR-0151): leading search
 * icon, `mountVanillaInput`, and a clear affordance. Keeps one stable input
 * while typing and focuses it only on the hidden→shown transition.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  type VanillaControl,
  type VanillaInputOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";

export interface TagsFilterCallbacks {
  onValueChange(value: string): void;
  onEscape(): void;
  onClear(): void;
}

export interface TagsFilterHandle {
  sync(show: boolean, filter: string): void;
  detach(): void;
  destroy(): void;
}

export function mountTagsFilter(
  root: HTMLElement,
  beforeEl: HTMLElement,
  callbacks: TagsFilterCallbacks,
): TagsFilterHandle {
  let disposed = false;
  let wrap: HTMLDivElement | null = null;
  let input: VanillaControl<VanillaInputOptions> | null = null;
  let clear: ReturnType<typeof mountVanillaButton> | null = null;
  let showing = false;

  const host = document.createElement("div");
  host.className = "shrink-0 px-2 pt-2";

  const destroyInput = (): void => {
    input?.destroy();
    input = null;
    clear?.destroy();
    clear = null;
    wrap?.remove();
    wrap = null;
  };

  const createInput = (value: string): void => {
    const nextWrap = document.createElement("div");
    nextWrap.className = "relative flex w-full items-center";
    const leading = document.createElement("span");
    leading.className =
      "pointer-events-none absolute left-2.5 flex items-center text-[var(--sat-text-muted)]";
    const leadingIcon = createIconSvg("search", { size: 13 });
    if (leadingIcon) leading.appendChild(leadingIcon);
    const nextInput = mountVanillaInput({
      value,
      ariaLabel: "Filter tags",
      className:
        "h-8 w-full rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] pl-7 pr-7 sat-type-compact text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
      attributes: { placeholder: "Filter tags…" },
      onValueChange: (nextValue) => {
        if (!disposed) callbacks.onValueChange(nextValue);
      },
    });
    const inputEl = nextInput.element as HTMLInputElement;
    inputEl.addEventListener("input", () => {
      if (!disposed) callbacks.onValueChange(inputEl.value);
    });
    inputEl.addEventListener("change", () => {
      if (!disposed) callbacks.onValueChange(inputEl.value);
    });
    inputEl.addEventListener("keydown", (event) => {
      if (disposed) return;
      if ((event as KeyboardEvent).key === "Escape") callbacks.onEscape();
    });
    const nextClear = mountVanillaButton({
      type: "button",
      ariaLabel: "Clear search",
      className:
        "absolute right-1.5 inline-flex size-5 items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
      onClick: () => {
        if (disposed) return;
        nextInput.update({ value: "" });
        inputEl.focus();
        callbacks.onClear();
      },
    });
    const clearIcon = createIconSvg("close", { size: 12 });
    if (clearIcon) nextClear.element.appendChild(clearIcon);
    nextWrap.append(leading, inputEl, nextClear.element);
    wrap = nextWrap;
    input = nextInput;
    clear = nextClear;
    host.replaceChildren(nextWrap);
  };

  return {
    sync(show, filter) {
      if (disposed) return;
      if (show) {
        if (host.parentElement !== root) root.insertBefore(host, beforeEl);
        if (!wrap) createInput(filter);
        if (input && (input.element as HTMLInputElement).value !== filter) {
          input.update({ value: filter });
        }
        if (clear) clear.element.hidden = filter.length === 0;
        if (!showing) input?.element.focus();
      } else {
        destroyInput();
        host.remove();
      }
      showing = show;
    },
    detach() {
      destroyInput();
      host.remove();
      showing = false;
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      destroyInput();
      host.remove();
    },
  };
}
