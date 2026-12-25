/**
 * Native imperative right-dock calendar view (ADR-0149 / ADR-0151).
 * Monthly activity grid backed by `app.endpoints.queries.calendar_activity`,
 * live settings, and vault freshness events; zero React.
 */
import type { BasaltView, ViewMountContext } from "@workspace/app-api";
import { createIconSvg } from "@workspace/icons";
import { expectSuccess } from "@workspace/platform";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore, createDebouncer } from "@workspace/utils/pure";
import { resolveWeekStart } from "../lib/resolveWeekStart";
import type { DayActivity } from "../types";

export interface DailyCalendarViewOptions {
  readonly openDailyNote?: (date: Date) => void | Promise<unknown>;
  readonly openWeeklyNote?: (weekStart: Date) => void | Promise<unknown>;
}

const CALENDAR_REFRESH_DEBOUNCE_MS = 150;

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function isoOf(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month, day));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function localDateFromIso(iso: string): Date {
  return new Date(
    Number(iso.slice(0, 4)),
    Number(iso.slice(5, 7)) - 1,
    Number(iso.slice(8, 10)),
  );
}

function buildWeeks(
  year: number,
  month: number,
  weekStartsOn: number,
): Array<Array<{ iso: string; day: number; inMonth: boolean }>> {
  const first = new Date(Date.UTC(year, month, 1));
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() - weekStartsOn + 7) % 7;
  const cells = lead + daysInMonth;
  const weekCount = Math.ceil(cells / 7);
  const weeks: Array<Array<{ iso: string; day: number; inMonth: boolean }>> = [];
  for (let week = 0; week < weekCount; week += 1) {
    const days = [];
    for (let column = 0; column < 7; column += 1) {
      const dayNumber = week * 7 + column - lead + 1;
      const date = new Date(Date.UTC(year, month, dayNumber));
      days.push({
        iso: isoOf(year, month, dayNumber),
        day: date.getUTCDate(),
        inMonth: dayNumber >= 1 && dayNumber <= daysInMonth,
      });
    }
    weeks.push(days);
  }
  return weeks;
}

function weekNumberFor(iso: string): number {
  const date = new Date(`${iso}T00:00:00Z`);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil((((target.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
}

export function createDailyCalendarBasaltView(
  options: DailyCalendarViewOptions = {},
): BasaltView {
  let mounted: ViewMountContext | null = null;
  let container: HTMLElement | null = null;
  let disposables: DisposableStore | null = null;
  let year = new Date().getFullYear();
  let month = new Date().getMonth();
  let activity: Record<string, DayActivity | undefined> = {};
  let disposed = false;
  let fetchSeq = 0;
  let visible = true;
  let stale = false;
  let debouncer: ReturnType<typeof createDebouncer> | null = null;
  let refresh: (() => void) | null = null;

  const setting = (key: string, fallback: unknown): unknown => {
    const value = mounted?.app.settings.get(key);
    return value === undefined ? fallback : value;
  };

  const loadActivity = async () => {
    const ctx = mounted;
    if (!ctx || disposed || !visible) {
      stale = true;
      return;
    }
    const seq = ++fetchSeq;
    const folder = setting("dailyNotesFolder", "Daily") as string;
    const dateFormat = setting("dailyNoteDateFormat", "YYYY-MM-DD") as string;
    try {
      const data = await ctx.app.endpoints.queries
        .calendar_activity({
          parent: folder,
          date_format: dateFormat,
          year,
          month: month + 1,
        })
        .then(expectSuccess);
      if (disposed || seq !== fetchSeq) return;
      activity = Object.fromEntries(
        Object.entries(data).filter(
          (entry): entry is [string, DayActivity] => entry[1] !== undefined,
        ),
      );
      refresh?.();
    } catch (err) {
      console.warn(`calendar_activity failed (${year}-${month + 1}):`, err);
    }
  };

  const mountInto = () => {
    const host = container;
    if (!host) return;
    host.replaceChildren();
    const root = document.createElement("div");
    root.className =
      "flex h-full flex-col overflow-y-auto bg-[var(--sat-surface-2)] p-2";
    root.setAttribute("data-basalt-daily-calendar", "");

    const header = document.createElement("div");
    header.className = "mb-1 flex items-center justify-between";

    const prevBtn = mountVanillaButton({
      type: "button",
      ariaLabel: "Previous month",
      className:
        "inline-flex size-7 items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
      onClick: () => {
        month -= 1;
        if (month < 0) {
          month = 11;
          year -= 1;
        }
        void loadActivity();
        mountInto();
      },
    });
    const prevIcon = createIconSvg("chevron-left", { size: 16 });
    if (prevIcon) prevBtn.element.appendChild(prevIcon);

    const label = document.createElement("span");
    label.className =
      "sat-type-compact font-semibold text-[var(--sat-text-primary)]";
    label.textContent = new Date(Date.UTC(year, month, 1)).toLocaleString(
      undefined,
      { month: "long", year: "numeric", timeZone: "UTC" },
    );

    const nextBtn = mountVanillaButton({
      type: "button",
      ariaLabel: "Next month",
      className:
        "inline-flex size-7 items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
      onClick: () => {
        month += 1;
        if (month > 11) {
          month = 0;
          year += 1;
        }
        void loadActivity();
        mountInto();
      },
    });
    const nextIcon = createIconSvg("chevron-right", { size: 16 });
    if (nextIcon) nextBtn.element.appendChild(nextIcon);

    header.append(prevBtn.element, label, nextBtn.element);

    const weekStartSetting = setting("calendarWeekStart", "auto") as string;
    const locale = typeof navigator !== "undefined" ? navigator.language : "en";
    const weekStartsOn = resolveWeekStart(weekStartSetting, locale);
    const showWeekNumbers = Boolean(setting("calendarShowWeekNumbers", true));

    const grid = document.createElement("div");
    grid.className = "grid gap-0.5";
    grid.style.gridTemplateColumns = showWeekNumbers
      ? "1.25rem repeat(7, minmax(0, 1fr))"
      : "repeat(7, minmax(0, 1fr))";

    const weekdays =
      weekStartsOn === 1
        ? ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
        : weekStartsOn === 0
          ? ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]
          : ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
    if (showWeekNumbers) {
      const spacer = document.createElement("span");
      grid.appendChild(spacer);
    }
    for (const day of weekdays) {
      const el = document.createElement("span");
      el.className =
        "py-1 text-center sat-type-micro uppercase text-[var(--sat-text-muted)]";
      el.textContent = day;
      grid.appendChild(el);
    }

    const todayIso = (() => {
      const now = new Date();
      return isoOf(now.getFullYear(), now.getMonth(), now.getDate());
    })();

    for (const week of buildWeeks(year, month, weekStartsOn)) {
      if (showWeekNumbers) {
        const weekStartIso = week[0]!.iso;
        const weekBtn = mountVanillaButton({
          type: "button",
          ariaLabel: `Open weekly note for week ${weekNumberFor(weekStartIso)}`,
          className:
            "sat-type-micro text-[var(--sat-text-muted)] opacity-60 hover:opacity-100",
          onClick: () => {
            void options.openWeeklyNote?.(localDateFromIso(weekStartIso));
          },
        });
        weekBtn.element.textContent = String(weekNumberFor(weekStartIso));
        grid.appendChild(weekBtn.element);
      }
      for (const cell of week) {
        const dayActivity = activity[cell.iso];
        const btn = mountVanillaButton({
          type: "button",
          ariaLabel: `${cell.iso}${dayActivity?.exists ? " (has daily note)" : ""}`,
          className: [
            "relative flex h-8 flex-col items-center justify-center rounded-[var(--sat-radius-sm)] sat-type-compact",
            cell.inMonth
              ? "text-[var(--sat-text-primary)]"
              : "text-[var(--sat-text-muted)] opacity-50",
            cell.iso === todayIso
              ? "bg-[var(--sat-accent-fill)]/15 font-semibold text-[var(--sat-accent-primary)]"
              : "hover:bg-[var(--sat-surface-3)]",
          ].join(" "),
          onClick: () => {
            void options.openDailyNote?.(localDateFromIso(cell.iso));
          },
        });
        const number = document.createElement("span");
        number.textContent = String(cell.day);
        btn.element.appendChild(number);
        if (dayActivity?.exists) {
          const dots = document.createElement("span");
          dots.className = "mt-0.5 flex items-center justify-center gap-0.5";
          if (dayActivity.word_count > 0) {
            const dot = document.createElement("span");
            dot.className =
              "size-1 rounded-full bg-[var(--sat-state-success)]";
            dots.appendChild(dot);
          }
          if (dayActivity.unfinished_tasks > 0) {
            const dot = document.createElement("span");
            dot.className =
              "size-1 rounded-full bg-[var(--sat-state-warning)]";
            dots.appendChild(dot);
          }
          btn.element.appendChild(dots);
        }
        grid.appendChild(btn.element);
      }
    }

    root.append(header, grid);
    host.appendChild(root);
  };

  return {
    type: "daily-calendar",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      if (disposed) return;
      mounted = ctx;
      container = containerEl;
      const store = new DisposableStore();
      disposables = store;
      refresh = mountInto;
      debouncer = createDebouncer(() => {
        void loadActivity();
      }, CALENDAR_REFRESH_DEBOUNCE_MS);
      store.add(() => debouncer?.dispose());
      const events = ctx.app.events;
      const schedule = () => {
        if (disposed) return;
        if (!visible) {
          stale = true;
          return;
        }
        debouncer?.schedule();
      };
      const folder = (setting("dailyNotesFolder", "Daily") as string).replace(/\/+$/, "");
      const relevant = (batch: {
        truncated?: boolean;
        paths?: Iterable<string>;
        changes?: ReadonlyArray<{ path: string }>;
      }): boolean => {
        if (batch.truncated) return true;
        const paths = batch.paths ?? batch.changes?.map((c) => c.path) ?? [];
        for (const path of paths) {
          if (!folder || path === folder || path.startsWith(`${folder}/`)) {
            return true;
          }
        }
        return false;
      };
      store.add(
        events.on("vault:changed", (batch) => {
          if (relevant(batch)) schedule();
        }),
      );
      store.add(
        events.on("vault:external-changed", (batch) => {
          if (relevant(batch)) schedule();
        }),
      );
      store.add(
        events.on("vault:structure-changed", (batch) => {
          if (relevant(batch)) schedule();
        }),
      );
      store.add(
        events.on("vault:links-changed", (batch) => {
          if (relevant(batch)) schedule();
        }),
      );
      store.add(events.on("vault:revalidated", schedule));
      store.add(events.on("vault:indexing-complete", schedule));
      store.add(
        events.on("vault:reset", () => {
          activity = {};
          schedule();
        }),
      );
      store.add(
        ctx.app.settings.onChanged(({ key }) => {
          if (
            key === "dailyNotesFolder" ||
            key === "dailyNoteDateFormat"
          ) {
            void loadActivity();
          } else {
            mountInto();
          }
        }),
      );
      mountInto();
      void loadActivity();
    },
    onShow(): void {
      visible = true;
      if (stale) {
        stale = false;
        void loadActivity();
      }
    },
    onHide(): void {
      visible = false;
    },
    dispose(): void {
      disposed = true;
      fetchSeq += 1;
      disposables?.dispose();
      disposables = null;
      mounted = null;
      container = null;
      refresh = null;
      debouncer = null;
    },
  };
}
