import {
  HIGHLIGHT_COLORS,
  type ComposerOption,
  type ComposerStep,
} from "@workspace/editor";
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaPopover,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { cn } from "@workspace/ui/lib/utils";

import {
  chooseComposerStep,
  dismissComposerStep,
  formatIsoDate,
  getComposerStep,
  hoverComposerStep,
  parseIsoDate,
  setComposerMonth,
  subscribeComposerStep,
  type PendingComposerStep,
} from "../lib/composerOverlay";
import { isComposerGridOptionSelected } from "../lib/composerGrid";
import {
  HOVER_WASH,
  ROW_BASE,
  ROW_IDLE,
  ROW_SELECTED,
} from "../lib/composerStyles";

export interface ComposerOverlayHandle {
  destroy(): void;
}

const SWATCH_COLORS: Record<string, string> = Object.freeze(Object.fromEntries(
  HIGHLIGHT_COLORS.map((color) => [color.id, color.swatch]),
));

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const POPOVER_BASE_CLASS =
  "gap-0 overflow-hidden rounded-[var(--sat-radius-md)] border p-0 ring-0 border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-md)]";

const OPTION_ICON_NAMES: readonly string[] = Object.freeze([
  "chevrons-up",
  "chevron-up",
  "minus",
  "chevron-down",
  "chevrons-down",
]);

/**
 * Native composer structure surface (ADR-099/ADR-0151): modeless anchored
 * popover with calendar, grid, list and swatch steps. Focus stays in the
 * editor; keyboard routing is provided by the host keybinding scope.
 */
export function mountComposerOverlay(): ComposerOverlayHandle {
  let destroyed = false;
  let popover: VanillaPopover | null = null;
  let triggerEl: HTMLDivElement | null = null;
  let contentEl: HTMLDivElement | null = null;
  let contentControls: Array<VanillaControl<VanillaButtonOptions>> = [];
  let pointerCleanup: (() => void) | null = null;

  const destroyContentControls = (): void => {
    for (const control of contentControls) control.destroy();
    contentControls = [];
  };

  const teardown = (): void => {
    pointerCleanup?.();
    pointerCleanup = null;
    destroyContentControls();
    popover?.destroy();
    popover = null;
    triggerEl?.remove();
    triggerEl = null;
    contentEl = null;
  };

  const onPointerDown = (event: Event): void => {
    const target = event.target;
    if (contentEl && target instanceof Node && contentEl.contains(target)) {
      return;
    }
    if (getComposerStep()) dismissComposerStep();
  };

  const buildCalendar = (
    host: HTMLElement,
    dateIso: string,
    onPick: (iso: string) => void,
  ): void => {
    const selectedDate = parseIsoDate(dateIso);
    const year = selectedDate.getFullYear();
    const month = selectedDate.getMonth();
    const root = document.createElement("div");
    root.className = "px-1.5 pb-1";

    const nav = document.createElement("div");
    nav.className = "flex items-center justify-between gap-1 px-1 pb-1";
    const heading = document.createElement("span");
    heading.className =
      "flex h-8 items-center justify-center sat-type-compact font-medium text-[var(--sat-text-primary)]";
    heading.textContent = `${MONTH_NAMES[month] ?? ""} ${year}`;

    const navButtonClass =
      "inline-flex size-7 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] border-0 bg-transparent p-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]";
    const previous = mountVanillaButton({
      type: "button",
      ariaLabel: "Previous month",
      className: navButtonClass,
      onClick: () => {
        setComposerMonth(new Date(year, month - 1, 1));
      },
    });
    const previousIcon = createIconSvg("chevron-left", { size: 14 });
    if (previousIcon) previous.element.appendChild(previousIcon);
    const next = mountVanillaButton({
      type: "button",
      ariaLabel: "Next month",
      className: navButtonClass,
      onClick: () => {
        setComposerMonth(new Date(year, month + 1, 1));
      },
    });
    const nextIcon = createIconSvg("chevron-right", { size: 14 });
    if (nextIcon) next.element.appendChild(nextIcon);
    contentControls.push(previous, next);
    nav.append(previous.element, heading, next.element);

    const weekdayRow = document.createElement("div");
    weekdayRow.className = "grid grid-cols-7 gap-0.5";
    for (const weekday of WEEKDAYS) {
      const cell = document.createElement("span");
      cell.setAttribute("role", "columnheader");
      cell.className =
        "flex h-6 items-center justify-center sat-type-micro font-normal uppercase text-[var(--sat-text-muted)]";
      cell.textContent = weekday;
      weekdayRow.appendChild(cell);
    }

    const grid = document.createElement("div");
    grid.setAttribute("role", "grid");
    grid.setAttribute("aria-label", `${MONTH_NAMES[month] ?? ""} ${year}`);
    grid.className = "grid w-full grid-cols-7 gap-0.5";
    const firstDay = new Date(year, month, 1);
    const startOffset = firstDay.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const todayIso = formatIsoDate(new Date());

    for (let cellIndex = 0; cellIndex < totalCells; cellIndex += 1) {
      const dayNumber = cellIndex - startOffset + 1;
      if (dayNumber < 1 || dayNumber > daysInMonth) {
        const blank = document.createElement("span");
        blank.className = "size-8";
        grid.appendChild(blank);
        continue;
      }
      const dayDate = new Date(year, month, dayNumber);
      const iso = formatIsoDate(dayDate);
      const isSelected = iso === dateIso;
      const isToday = iso === todayIso;
      const day = mountVanillaButton({
        type: "button",
        ariaLabel: iso,
        className: cn(
          "relative inline-flex size-8 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] border-0 bg-transparent p-0 sat-type-compact tabular-nums text-[var(--sat-text-secondary)] outline-hidden transition-colors",
          HOVER_WASH,
          isToday && "font-medium text-[var(--sat-accent-primary)]",
          isSelected &&
            "bg-[var(--sat-accent-fill)] font-medium text-[var(--sat-text-on-accent)] hover:bg-[var(--sat-accent-fill)]",
        ),
        attributes: {
          "data-value": iso,
          ...(isSelected ? { "data-selected": "" } : {}),
          ...(isToday ? { "data-today": "" } : {}),
        },
        onClick: () => onPick(iso),
      });
      day.element.textContent = String(dayNumber);
      day.element.addEventListener("mousedown", (event) => {
        event.preventDefault();
      });
      contentControls.push(day);
      grid.appendChild(day.element);
    }

    root.append(nav, weekdayRow, grid);
    host.appendChild(root);
  };

  const buildGrid = (
    host: HTMLElement,
    step: ComposerStep,
    highlight: number,
  ): void => {
    const columns = Math.max(1, step.gridColumns ?? 8);
    const wrapper = document.createElement("div");
    wrapper.className = "px-2 pt-1 pb-2";
    const list = document.createElement("div");
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", "Table size");
    list.setAttribute("aria-multiselectable", "true");
    list.setAttribute("tabindex", "-1");
    list.className = "grid gap-1";
    list.style.gridTemplateColumns = `repeat(${columns}, 28px)`;
    step.options.forEach((option, index) => {
      const cell = document.createElement("div");
      cell.setAttribute("role", "option");
      cell.setAttribute("tabindex", "-1");
      cell.setAttribute("aria-label", option.label);
      const inSelection = isComposerGridOptionSelected(
        index,
        highlight,
        columns,
      );
      cell.setAttribute("aria-selected", String(inSelection));
      cell.className = cn(
        "h-7 w-7 cursor-pointer rounded-none border border-[var(--sat-layout-border)]",
        inSelection && "bg-[var(--sat-editor-selection)]",
        index === highlight && "bg-[var(--sat-editor-accent)]",
      );
      cell.addEventListener("mouseenter", () => hoverComposerStep(index));
      cell.addEventListener("click", () => chooseComposerStep(option.id));
      list.appendChild(cell);
    });
    wrapper.appendChild(list);
    host.appendChild(wrapper);
  };

  const buildOptionRow = (
    host: HTMLElement,
    option: ComposerOption,
    selected: boolean,
    active: boolean,
  ): void => {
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
      dot.style.backgroundColor =
        SWATCH_COLORS[option.swatch] ?? "transparent";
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
    host.appendChild(row);
  };

  const buildContent = (
    content: HTMLDivElement,
    pending: PendingComposerStep,
  ): void => {
    content.replaceChildren();
    const { request, highlight, date } = pending;
    const { step } = request;
    const headerValue =
      step.surface === "grid"
        ? step.options[highlight]?.label
        : request.draft.length > 0
          ? request.draft.join(" · ")
          : undefined;

    const preventMouseDown = (event: Event): void => event.preventDefault();
    content.addEventListener("mousedown", preventMouseDown);

    if (step.title || headerValue) {
      const header = document.createElement("div");
      header.className =
        "flex items-center justify-between gap-2 px-3 pt-2 pb-1";
      if (step.title) {
        const title = document.createElement("span");
        title.className =
          "sat-type-compact font-medium text-[var(--sat-text-muted)]";
        title.textContent = step.title;
        header.appendChild(title);
      }
      if (headerValue) {
        const value = document.createElement("span");
        value.className =
          "sat-type-compact truncate font-medium tabular-nums text-[var(--sat-text-primary)]";
        value.textContent = headerValue;
        header.appendChild(value);
      }
      content.appendChild(header);
    }

    if (step.surface === "calendar") {
      buildCalendar(content, date, (iso) => chooseComposerStep(iso));
    } else if (step.surface === "grid") {
      buildGrid(content, step, highlight);
    } else {
      const listbox = document.createElement("div");
      listbox.setAttribute("role", "listbox");
      listbox.setAttribute("aria-label", step.title);
      listbox.className = "grid grid-cols-1 gap-0.5 px-1.5 pb-1.5";
      step.options.forEach((option, index) => {
        buildOptionRow(
          listbox,
          option,
          index === highlight,
          step.surface === "swatches" && option.id === step.value,
        );
      });
      content.appendChild(listbox);
    }
  };

  const render = (): void => {
    if (destroyed) return;
    const pending = getComposerStep();
    if (!pending || !pending.rect) {
      teardown();
      return;
    }
    teardown();
    const rect = pending.rect;
    const { step } = pending.request;

    triggerEl = document.createElement("div");
    triggerEl.style.position = "fixed";
    triggerEl.style.left = `${rect.left}px`;
    triggerEl.style.top = `${rect.top}px`;
    triggerEl.style.width = `${Math.max(0, rect.width)}px`;
    triggerEl.style.height = `${Math.max(0, rect.height)}px`;
    triggerEl.style.pointerEvents = "none";
    triggerEl.style.opacity = "0";
    triggerEl.setAttribute("aria-hidden", "true");
    document.body.appendChild(triggerEl);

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
      className: cn(
        POPOVER_BASE_CLASS,
        step.surface === "calendar"
          ? "w-[248px]"
          : "w-fit min-w-[140px] max-w-[280px]",
      ),
      contentAttributes: {
        role: "dialog",
        "aria-label": step.title,
      },
      onOpenChange: (open) => {
        if (!open) dismissComposerStep();
      },
      onContentChange: (content) => {
        contentEl = content;
        if (content) buildContent(content, pending);
      },
    });

    pointerCleanup = () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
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
