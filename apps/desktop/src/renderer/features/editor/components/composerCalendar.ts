import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { cn } from "@workspace/ui/lib/utils";

import {
  formatIsoDate,
  parseIsoDate,
  setComposerMonth,
} from "../lib/composerOverlay";
import { HOVER_WASH } from "../lib/composerStyles";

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

const DAY_BASE_CLASS =
  "relative inline-flex size-8 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] border-0 bg-transparent p-0 sat-type-compact tabular-nums text-[var(--sat-text-secondary)] outline-hidden transition-colors";
const DAY_TODAY_CLASS = "font-medium text-[var(--sat-accent-primary)]";
const DAY_SELECTED_CLASS =
  "bg-[var(--sat-accent-fill)] font-medium text-[var(--sat-text-on-accent)] hover:bg-[var(--sat-accent-fill)]";

function dayClass(selected: boolean, today: boolean): string {
  return cn(
    DAY_BASE_CLASS,
    HOVER_WASH,
    today && DAY_TODAY_CLASS,
    selected && DAY_SELECTED_CLASS,
  );
}

export interface ComposerCalendarHandle {
  update(dateIso: string): void;
  destroy(): void;
}

export function mountComposerCalendar(
  host: HTMLElement,
  initialDateIso: string,
  onPick: (iso: string) => void,
): ComposerCalendarHandle {
  const root = document.createElement("div");
  root.className = "px-1.5 pb-1";
  host.appendChild(root);

  let controls: Array<VanillaControl<VanillaButtonOptions>> = [];
  let days: Array<{ iso: string; control: VanillaControl<VanillaButtonOptions> }> =
    [];
  let renderedMonth: string | null = null;

  const clear = (): void => {
    for (const control of controls) control.destroy();
    controls = [];
    days = [];
    root.replaceChildren();
  };

  const renderMonth = (year: number, month: number, dateIso: string): void => {
    clear();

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
    controls.push(previous, next);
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
        className: dayClass(isSelected, isToday),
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
      controls.push(day);
      days.push({ iso, control: day });
      grid.appendChild(day.element);
    }

    root.append(nav, weekdayRow, grid);
    renderedMonth = `${year}-${month}`;
  };

  const updateDays = (dateIso: string): void => {
    const todayIso = formatIsoDate(new Date());
    for (const { iso, control } of days) {
      const selected = iso === dateIso;
      const isToday = iso === todayIso;
      control.update({
        className: dayClass(selected, isToday),
        attributes: {
          "data-value": iso,
          ...(selected ? { "data-selected": "" } : {}),
          ...(isToday ? { "data-today": "" } : {}),
        },
      });
    }
  };

  const update = (dateIso: string): void => {
    const selectedDate = parseIsoDate(dateIso);
    const year = selectedDate.getFullYear();
    const month = selectedDate.getMonth();
    const monthKey = `${year}-${month}`;
    if (monthKey !== renderedMonth) {
      renderMonth(year, month, dateIso);
      return;
    }
    updateDays(dateIso);
  };

  update(initialDateIso);
  return {
    update,
    destroy() {
      clear();
      root.remove();
    },
  };
}
