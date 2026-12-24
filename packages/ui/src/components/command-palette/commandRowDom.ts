import { createIconSvg } from "../icons";
import { createHighlightedTextElement, createTextSpan } from "../prompt/highlightDom";
import type { PromptRowHandle, PromptRowViewState } from "../prompt/PromptList";
import { toggleClassName } from "../ui/toggle";
import { mountVanillaToggle, type VanillaToggleOptions } from "../ui/vanilla-primitive";
import { cn } from "../../lib/utils";
import type { CommandItemProps } from "./types";

export interface CommandRowOptions {
  onSelect: (event?: Event) => void;
  onTogglePin?: (item: CommandItemProps) => void;
}

const ROW_BASE =
  "group min-w-0 w-full flex items-center justify-between px-3 py-2 text-left rounded-md transition-colors cursor-pointer select-none";
const ROW_SELECTED =
  "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] font-medium";

const TOGGLE_EXTRA =
  "h-6 w-6 p-0 border-0 bg-transparent transition-all duration-150 shrink-0 cursor-pointer focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--sat-accent-primary)] focus-visible:opacity-100 data-[pressed]:bg-transparent data-[pressed]:border-transparent";
const TOGGLE_PINNED =
  "opacity-100 text-[var(--sat-accent-primary)] data-[pressed]:text-[var(--sat-accent-primary)] hover:bg-[var(--sat-surface-4)]";
const TOGGLE_SELECTED =
  "opacity-60 hover:opacity-100 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-4)]";
const TOGGLE_IDLE =
  "opacity-0 group-hover:opacity-60 hover:!opacity-100 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-4)]";

export interface SplitCommandName {
  prefix: string | null;
  remainder: string;
  separatorStart: number;
  remainderStart: number;
}

export function splitCommandName(name: string): SplitCommandName {
  const separatorStart = name.indexOf(": ");
  if (separatorStart <= 0) {
    return { prefix: null, remainder: name, separatorStart: -1, remainderStart: 0 };
  }
  const remainderStart = separatorStart + 2;
  return {
    prefix: name.slice(0, separatorStart),
    remainder: name.slice(remainderStart),
    separatorStart,
    remainderStart,
  };
}

function splitIndices(
  indices: readonly number[] | undefined,
  split: SplitCommandName,
): { prefix?: number[]; remainder?: number[] } {
  if (!indices || split.prefix === null) return {};
  const prefix: number[] = [];
  const remainder: number[] = [];
  for (const index of indices) {
    if (index < split.separatorStart) prefix.push(index);
    else if (index >= split.remainderStart) remainder.push(index - split.remainderStart);
  }
  return { prefix, remainder };
}

function toggleClass(pinned: boolean, selected: boolean): string {
  const stateClass = pinned ? TOGGLE_PINNED : selected ? TOGGLE_SELECTED : TOGGLE_IDLE;
  return toggleClassName("icon-xs", cn(TOGGLE_EXTRA, stateClass));
}

function createBookmarkSvg(pinned: boolean, label?: string): SVGSVGElement {
  const svg = createIconSvg("bookmark", {
    size: 14,
    stroke: 1.75,
    className: "size-3.5",
    fill: pinned ? "currentColor" : "none",
    ariaLabel: label,
  });
  if (!svg) throw new Error("bookmark icon is missing from the registry");
  return svg;
}

export function createCommandRow(
  initialState: PromptRowViewState<CommandItemProps> & {
    select: (event?: Event) => void;
  },
  options: CommandRowOptions,
): PromptRowHandle<CommandItemProps> {
  let item = initialState.item;
  let optionId = initialState.optionId;
  let selected = initialState.selected;
  let localPinned = Boolean(item.isPinned);
  let previousPinned = item.isPinned;
  let toggle: ReturnType<typeof mountVanillaToggle> | null = null;
  let toggleSvg: SVGSVGElement | null = null;
  let leftSignature = "";

  const row = document.createElement("div");
  row.id = optionId;
  row.setAttribute("role", "option");
  row.tabIndex = -1;

  const left = document.createElement("span");
  left.className = "flex min-w-0 items-center gap-3";
  const right = document.createElement("span");
  right.className = "flex shrink-0 items-center gap-2";
  row.append(left, right);

  const onClick = (event: Event) => options.onSelect(event);
  row.addEventListener("click", onClick);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") options.onSelect(event);
  };
  row.addEventListener("keydown", onKeyDown);

  let nameSpan: HTMLElement | null = null;

  function syncLeft(): void {
    const split = splitCommandName(item.name);
    const matched = splitIndices(item.indices, split);
    const signature = JSON.stringify([
      item.id,
      item.name,
      item.indices,
      item.badge,
      item.icon ?? null,
    ]);
    if (signature !== leftSignature) {
      leftSignature = signature;
      left.replaceChildren();
      if (item.icon !== undefined && item.icon !== null) {
        const icon = createIconSvg(item.icon, { size: 16, stroke: 1.75 });
        if (icon) {
          const iconSpan = document.createElement("span");
          iconSpan.className =
            "flex h-4 w-4 shrink-0 items-center opacity-70";
          iconSpan.appendChild(icon);
          left.appendChild(iconSpan);
        }
      }
      nameSpan = document.createElement("span");
      nameSpan.className = "truncate text-[var(--sat-text-primary)]";
      if (split.prefix !== null) {
        const prefix = document.createElement("span");
        prefix.className = "text-[var(--sat-text-muted)]";
        prefix.appendChild(
          createTextSpan(split.prefix, { indices: matched.prefix, indexUnit: "utf16" }),
        );
        const sep = document.createElement("span");
        sep.className = "text-[var(--sat-text-muted)]";
        sep.textContent = ": ";
        nameSpan.append(
          prefix,
          sep,
          createTextSpan(split.remainder, {
            indices: matched.remainder,
            indexUnit: "utf16",
          }),
        );
      } else {
        nameSpan.appendChild(
          createHighlightedTextElement({
            text: item.name,
            indices: item.indices,
            indexUnit: "utf16",
          }),
        );
      }
      left.appendChild(nameSpan);
      if (item.badge) {
        const badge = document.createElement("span");
        badge.className =
          "shrink-0 rounded-sm border px-1 py-px sat-type-micro font-medium uppercase leading-none tracking-wide";
        badge.style.color = "var(--sat-accent-primary)";
        badge.style.borderColor =
          "color-mix(in oklch, var(--sat-accent-fill) 32%, transparent)";
        badge.style.backgroundColor =
          "color-mix(in oklch, var(--sat-accent-fill) 10%, transparent)";
        badge.textContent = item.badge;
        left.appendChild(badge);
      }
    }
    void nameSpan;
  }

  function syncToggle(pinned: boolean, isSelected: boolean): void {
    const showToggle = Boolean(item.canPin && options.onTogglePin);
    if (!showToggle) {
      if (toggle) {
        toggle.destroy();
        toggle = null;
        toggleSvg = null;
      }
      return;
    }
    if (!toggle) {
      const toggleOptions: VanillaToggleOptions = {
        ariaLabel: `Pin ${item.name}`,
        pressed: pinned,
        className: toggleClass(pinned, isSelected),
        onPressedChange: () => {
          localPinned = !localPinned;
          sync();
          options.onTogglePin?.(item);
          sync();
        },
      };
      toggle = mountVanillaToggle(toggleOptions);
      toggle.element.addEventListener("click", (event) => event.stopPropagation());
      toggleSvg = createBookmarkSvg(pinned);
      toggle.element.appendChild(toggleSvg);
    } else {
      if (toggleSvg) toggleSvg.setAttribute("fill", pinned ? "currentColor" : "none");
      toggle.update({
        ariaLabel: `Pin ${item.name}`,
        pressed: pinned,
        className: toggleClass(pinned, isSelected),
      });
    }
  }

  function syncRight(): void {
    const pinned = Boolean(localPinned);
    const showToggle = Boolean(item.canPin && options.onTogglePin);
    if (toggle) toggle.element.remove();
    right.replaceChildren();
    if (item.category) {
      const category = document.createElement("span");
      category.className =
        "sat-type-label font-sans text-[var(--sat-text-muted)] truncate max-w-[200px]";
      category.textContent = item.category;
      right.appendChild(category);
    }
    if (item.shortcut) {
      const shortcut = document.createElement("kbd");
      shortcut.className =
        "sat-type-micro font-sans text-[var(--sat-text-muted)]";
      shortcut.textContent = item.shortcut;
      right.appendChild(shortcut);
    }
    if (pinned && !showToggle) {
      const pinnedIcon = createIconSvg("bookmark", {
        size: 14,
        stroke: 1.75,
        className: "size-3.5 text-[var(--sat-accent-primary)]",
        fill: "currentColor",
        ariaLabel: "Pinned",
      });
      if (pinnedIcon) right.appendChild(pinnedIcon);
    }
    if (selected) {
      const enter = document.createElement("kbd");
      enter.className =
        "sat-type-micro font-sans text-[var(--sat-text-muted)]";
      enter.textContent = "\u21b5";
      right.appendChild(enter);
    }
    syncToggle(pinned, selected);
    if (showToggle && toggle) right.appendChild(toggle.element);
  }

  function sync(): void {
    const pinned = Boolean(localPinned);
    row.id = optionId;
    row.setAttribute("aria-selected", selected ? "true" : "false");
    if (pinned) row.setAttribute("data-pinned", "true");
    else row.removeAttribute("data-pinned");
    row.className = cn(ROW_BASE, selected && ROW_SELECTED);
    syncLeft();
    syncRight();
  }

  sync();

  return {
    element: row,
    update(next) {
      const wasPinned = previousPinned;
      item = next.item;
      optionId = next.optionId;
      selected = next.selected;
      previousPinned = item.isPinned;
      if (item.isPinned !== wasPinned) {
        localPinned = Boolean(item.isPinned);
      }
      sync();
    },
    destroy() {
      toggle?.destroy();
      toggle = null;
      row.removeEventListener("click", onClick);
      row.removeEventListener("keydown", onKeyDown);
      row.remove();
    },
  };
}
