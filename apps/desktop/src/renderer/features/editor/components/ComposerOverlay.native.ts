import {
  HIGHLIGHT_COLORS,
  type ComposerOption,
  type ComposerStep,
} from "@workspace/editor";
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaPopover,
  type VanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { cn } from "@workspace/ui/lib/utils";

import {
  chooseComposerStep,
  dismissComposerStep,
  getComposerStep,
  hoverComposerStep,
  subscribeComposerStep,
  type PendingComposerStep,
} from "../lib/composerOverlay";
import { mountComposerCalendar, type ComposerCalendarHandle } from "./composerCalendar";
import { mountPromptGrid, type PromptGridHandle } from "./promptGrid";
import { ROW_BASE, ROW_IDLE, ROW_SELECTED } from "../lib/composerStyles";

export interface ComposerOverlayHandle {
  destroy(): void;
}

function swatchColor(id: string): string | undefined {
  return HIGHLIGHT_COLORS.find((color) => color.id === id)?.swatch;
}

const POPOVER_BASE_CLASS =
  "gap-0 overflow-hidden rounded-[var(--sat-radius-menu)] border p-0 ring-0 border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-lg)]";

const OPTION_ICON_NAMES: readonly string[] = Object.freeze([
  "chevrons-up",
  "chevron-up",
  "minus",
  "chevron-down",
  "chevrons-down",
]);

function surfaceWidthClass(surface: ComposerStep["surface"]): string {
  if (surface === "calendar") return "w-[248px]";
  if (surface === "grid") return "w-fit";
  return "w-fit min-w-[140px] max-w-[280px]";
}

function stepKeyOf(pending: PendingComposerStep): string {
  const { request } = pending;
  return `${request.sessionId}:${request.step.id}:${request.step.surface}`;
}

function chromeKeyOf(pending: PendingComposerStep): string {
  const { step } = pending.request;
  return `${step.id}:${step.surface}:${step.title}`;
}

const preventMouseDown = (event: Event): void => event.preventDefault();

function buildOptionRow(
  option: ComposerOption,
  selected: boolean,
  active: boolean,
): HTMLElement {
  const row = document.createElement("div");
  row.setAttribute("role", "option");
  row.setAttribute("tabindex", "-1");
  row.setAttribute("aria-selected", String(selected));
  row.className = cn(
    ROW_BASE,
    "cursor-pointer select-none",
    selected ? ROW_SELECTED : ROW_IDLE,
  );
  if (option.swatch) {
    const dot = document.createElement("span");
    dot.className = "size-3.5 shrink-0 rounded-full";
    dot.style.backgroundColor = swatchColor(option.swatch) ?? "transparent";
    dot.style.boxShadow =
      option.swatch === "default"
        ? "inset 0 0 0 1px var(--sat-layout-border)"
        : "none";
    row.appendChild(dot);
  } else if (option.icon && OPTION_ICON_NAMES.includes(option.icon)) {
    const icon = createIconSvg(option.icon, {
      size: 13,
      className: "shrink-0 opacity-70",
    });
    if (icon) row.appendChild(icon);
  }
  const label = document.createElement("span");
  label.className = "truncate";
  label.textContent = option.label;
  row.appendChild(label);
  if (active) {
    const check = createIconSvg("check", {
      size: 12,
      className: "ml-auto shrink-0 text-[var(--sat-accent-fill)]",
    });
    if (check) row.appendChild(check);
  }
  row.addEventListener("mousedown", (event) => event.preventDefault());
  row.addEventListener("click", () => chooseComposerStep(option.id));
  row.addEventListener("keydown", (event) => {
    if (event.key === "Enter") chooseComposerStep(option.id);
  });
  return row;
}

/**
 * Native composer structure surface (ADR-099/ADR-0151): modeless anchored
 * popover with calendar, grid, list and swatch steps. Focus stays in the
 * editor; keyboard routing is provided by the host keybinding scope. The
 * popover and its content reconcile in place per step, keeping the element
 * under the pointer across highlight and anchor updates.
 */
export function mountComposerOverlay(): ComposerOverlayHandle {
  let destroyed = false;
  let popover: VanillaPopover | null = null;
  let triggerEl: HTMLDivElement | null = null;
  let contentEl: HTMLDivElement | null = null;
  let pointerCleanup: (() => void) | null = null;
  let mountedKey: string | null = null;
  let chromeKey: string | null = null;
  let lastRect: { left: number; top: number; width: number; height: number } | null =
    null;

  let calendar: ComposerCalendarHandle | null = null;
  let gridHandle: PromptGridHandle | null = null;
  let headerEl: HTMLElement | null = null;
  let headerValueEl: HTMLElement | null = null;
  let optionRows: Array<{ row: HTMLElement; index: number }> = [];
  let contentKey: string | null = null;

  const resetContentState = (): void => {
    calendar?.destroy();
    calendar = null;
    gridHandle = null;
    headerEl = null;
    headerValueEl = null;
    optionRows = [];
    contentKey = null;
  };

  const teardown = (): void => {
    pointerCleanup?.();
    pointerCleanup = null;
    resetContentState();
    const currentPopover = popover;
    popover = null;
    contentEl = null;
    currentPopover?.destroy();
    triggerEl?.remove();
    triggerEl = null;
    mountedKey = null;
    chromeKey = null;
    lastRect = null;
  };

  const onPointerDown = (event: Event): void => {
    const target = event.target;
    if (contentEl && target instanceof Node && contentEl.contains(target)) {
      return;
    }
    if (getComposerStep()) dismissComposerStep();
  };

  const applyRect = (rect: DOMRect): void => {
    if (!triggerEl) return;
    const next = {
      left: rect.left,
      top: rect.top,
      width: Math.max(0, rect.width),
      height: Math.max(0, rect.height),
    };
    if (
      lastRect &&
      lastRect.left === next.left &&
      lastRect.top === next.top &&
      lastRect.width === next.width &&
      lastRect.height === next.height
    ) {
      return;
    }
    lastRect = next;
    triggerEl.style.left = `${next.left}px`;
    triggerEl.style.top = `${next.top}px`;
    triggerEl.style.width = `${next.width}px`;
    triggerEl.style.height = `${next.height}px`;
  };

  const createHeader = (
    step: ComposerStep,
    headerValue: string | undefined,
  ): HTMLElement | null => {
    if (!step.title && !headerValue) return null;
    const header = document.createElement("div");
    header.className = "flex items-center justify-between gap-2 px-3 pt-2 pb-1";
    if (step.title) {
      const title = document.createElement("span");
      title.className =
        "sat-type-compact font-medium text-[var(--sat-text-muted)]";
      title.textContent = step.title;
      header.appendChild(title);
    }
    if (headerValue !== undefined) {
      const value = document.createElement("span");
      value.className =
        "sat-type-compact truncate font-medium tabular-nums text-[var(--sat-text-primary)]";
      value.textContent = headerValue;
      header.appendChild(value);
      headerValueEl = value;
    }
    return header;
  };

  const updateHeader = (pending: PendingComposerStep): void => {
    const { request } = pending;
    const headerValue =
      request.draft.length > 0 ? request.draft.join(" · ") : undefined;
    if (headerValue === undefined) {
      if (headerValueEl) {
        headerValueEl.remove();
        headerValueEl = null;
      }
      return;
    }
    if (!headerValueEl) {
      if (!headerEl) {
        headerEl = createHeader(request.step, headerValue);
        if (headerEl && contentEl) contentEl.prepend(headerEl);
        return;
      }
      const value = document.createElement("span");
      value.className =
        "sat-type-compact truncate font-medium tabular-nums text-[var(--sat-text-primary)]";
      value.textContent = headerValue;
      headerEl.appendChild(value);
      headerValueEl = value;
      return;
    }
    if (headerValueEl.textContent !== headerValue) {
      headerValueEl.textContent = headerValue;
    }
  };

  const buildContent = (
    content: HTMLDivElement,
    pending: PendingComposerStep,
  ): void => {
    resetContentState();
    content.replaceChildren();
    contentKey = stepKeyOf(pending);
    const { request, highlight, date } = pending;
    const { step } = request;

    if (step.surface === "grid") {
      gridHandle = mountPromptGrid({
        title: step.title,
        ariaLabel: "Table size",
        options: step.options,
        columns: Math.max(1, step.gridColumns ?? 8),
        value: step.options[highlight]?.id,
        onPick: (id) => chooseComposerStep(id),
        onHighlight: (index) => hoverComposerStep(index),
      });
      gridHandle.setHighlight(highlight);
      content.appendChild(gridHandle.element);
      return;
    }

    const headerValue =
      request.draft.length > 0 ? request.draft.join(" · ") : undefined;
    headerEl = createHeader(step, headerValue);
    if (headerEl) content.appendChild(headerEl);

    if (step.surface === "calendar") {
      calendar = mountComposerCalendar(content, date, (iso) =>
        chooseComposerStep(iso),
      );
      return;
    }

    const listbox = document.createElement("div");
    listbox.setAttribute("role", "listbox");
    listbox.setAttribute("aria-label", step.title);
    listbox.className = "grid grid-cols-1 gap-0.5 px-1.5 pb-1.5";
    step.options.forEach((option, index) => {
      const row = buildOptionRow(
        option,
        index === highlight,
        step.surface === "swatches" && option.id === step.value,
      );
      optionRows.push({ row, index });
      listbox.appendChild(row);
    });
    content.appendChild(listbox);
  };

  const syncContent = (pending: PendingComposerStep): void => {
    const { request, highlight, date } = pending;
    const { step } = request;
    if (step.surface === "grid") {
      gridHandle?.setHighlight(highlight);
      return;
    }
    updateHeader(pending);
    if (step.surface === "calendar") {
      calendar?.update(date);
      return;
    }
    for (const { row, index } of optionRows) {
      const selected = index === highlight;
      if (row.getAttribute("aria-selected") === String(selected)) continue;
      row.setAttribute("aria-selected", String(selected));
      row.className = cn(
        ROW_BASE,
        "cursor-pointer select-none",
        selected ? ROW_SELECTED : ROW_IDLE,
      );
    }
  };

  const mountOverlay = (pending: PendingComposerStep): void => {
    const { step } = pending.request;
    mountedKey = stepKeyOf(pending);
    chromeKey = chromeKeyOf(pending);

    triggerEl = document.createElement("div");
    triggerEl.style.position = "fixed";
    triggerEl.style.pointerEvents = "none";
    triggerEl.style.opacity = "0";
    triggerEl.setAttribute("aria-hidden", "true");
    document.body.appendChild(triggerEl);
    if (pending.rect) applyRect(pending.rect);

    popover = mountVanillaPopover({
      open: true,
      triggerEl,
      modal: false,
      dismissible: true,
      initialFocus: "none",
      finalFocus: "none",
      side: "bottom",
      align: "start",
      sideOffset: 6,
      className: cn(POPOVER_BASE_CLASS, surfaceWidthClass(step.surface)),
      contentAttributes: {
        role: "dialog",
        "aria-label": step.title,
      },
      onOpenChange: (open) => {
        if (!open) dismissComposerStep();
      },
      onContentChange: (content) => {
        contentEl = content;
        if (content) {
          content.addEventListener("mousedown", preventMouseDown);
        } else {
          resetContentState();
        }
      },
    });

    if (contentEl) buildContent(contentEl, pending);

    pointerCleanup = () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
  };

  const render = (): void => {
    if (destroyed) return;
    const pending = getComposerStep();
    if (!pending || !pending.rect) {
      teardown();
      return;
    }
    if (!popover || !triggerEl) {
      mountOverlay(pending);
      return;
    }

    applyRect(pending.rect);
    const nextKey = stepKeyOf(pending);
    if (nextKey !== mountedKey || contentKey !== nextKey) {
      const nextChrome = chromeKeyOf(pending);
      if (nextChrome !== chromeKey) {
        chromeKey = nextChrome;
        popover.update({
          className: cn(
            POPOVER_BASE_CLASS,
            surfaceWidthClass(pending.request.step.surface),
          ),
          contentAttributes: {
            role: "dialog",
            "aria-label": pending.request.step.title,
          },
        });
      }
      mountedKey = nextKey;
      if (contentEl) buildContent(contentEl, pending);
      return;
    }
    syncContent(pending);
  };

  const onWindowBlur = (): void => {
    dismissComposerStep();
  };
  window.addEventListener("blur", onWindowBlur);
  const unsubscribe = subscribeComposerStep(render);
  render();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      window.removeEventListener("blur", onWindowBlur);
      teardown();
    },
  };
}
