/**
 * Pure vanilla DOM header bar for the `@fullcalendar/core` calendar leaf:
 * period navigation, view switcher, expandable event filter, done toggle,
 * and new-event trigger. Zero React imports (ADR-0151).
 */

import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaSegmentedControl,
  mountVanillaToggle,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaInputOptions,
  type VanillaSegmentedControl,
  type VanillaToggleOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";

export type CalendarViewId =
  | "dayGridMonth"
  | "timeGridWeek"
  | "timeGridDay"
  | "listWeek";

export const VIEW_TABS: readonly {
  readonly id: CalendarViewId;
  readonly label: string;
}[] = [
  { id: "dayGridMonth", label: "Month" },
  { id: "timeGridWeek", label: "Week" },
  { id: "timeGridDay", label: "Day" },
  { id: "listWeek", label: "Events" },
];

export interface EventCalendarHeaderState {
  readonly periodTitle: string;
  readonly view: CalendarViewId;
  readonly query: string;
  readonly searchOpen: boolean;
  readonly hideDone: boolean;
}

export interface EventCalendarHeaderCallbacks {
  readonly onPrev: () => void;
  readonly onToday: () => void;
  readonly onNext: () => void;
  readonly onSwitchView: (next: CalendarViewId) => void;
  readonly onQueryChange: (next: string) => void;
  readonly onSearchOpenChange: (open: boolean) => void;
  readonly onEscapeSearch: () => void;
  readonly onToggleHideDone: () => void;
  readonly onNewEvent: () => void;
}

export interface EventCalendarHeaderHandle {
  readonly element: HTMLElement;
  update(state: EventCalendarHeaderState): void;
  focusSearch(): void;
  destroy(): void;
}

function isCalendarViewId(value: string | null): value is CalendarViewId {
  return VIEW_TABS.some((tab) => tab.id === value);
}

function appendIcon(
  el: HTMLElement,
  name: string,
  size: number,
  className?: string,
): SVGSVGElement | null {
  const svg = createIconSvg(name, { size, className });
  if (svg) el.appendChild(svg);
  return svg;
}

function setToggleContent(el: HTMLElement, hideDone: boolean): void {
  el.replaceChildren();
  appendIcon(el, hideDone ? "check" : "checkbox", 14);
  el.appendChild(document.createTextNode("Done"));
}

/**
 * Mount the native calendar header bar into a standalone `<header>` element.
 */
export function mountEventCalendarHeader(
  initial: EventCalendarHeaderState,
  callbacks: EventCalendarHeaderCallbacks,
): EventCalendarHeaderHandle {
  const disposables = new DisposableStore();
  let state: EventCalendarHeaderState = { ...initial };
  let destroyed = false;

  const header = document.createElement("header");
  header.className = "event-calendar-header";

  const left = document.createElement("div");
  left.className = "event-calendar-header-left";

  const titleEl = document.createElement("h2");
  titleEl.className = "event-calendar-title sat-type-title";
  titleEl.textContent = state.periodTitle;

  const navFieldset = document.createElement("fieldset");
  navFieldset.className = "event-calendar-nav m-0 p-0";
  navFieldset.setAttribute("aria-label", "Calendar navigation");

  const prevBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    ariaLabel: "Previous period",
    className:
      "event-calendar-btn event-calendar-btn-ghost event-calendar-btn-icon event-calendar-nav-btn",
    onClick: () => callbacks.onPrev(),
  });
  appendIcon(prevBtn.element, "chevron-left", 14);

  const todayBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className:
      "event-calendar-btn event-calendar-btn-ghost event-calendar-btn-sm event-calendar-nav-btn event-calendar-nav-today",
    onClick: () => callbacks.onToday(),
  });
  todayBtn.element.textContent = "Today";

  const nextBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    ariaLabel: "Next period",
    className:
      "event-calendar-btn event-calendar-btn-ghost event-calendar-btn-icon event-calendar-nav-btn",
    onClick: () => callbacks.onNext(),
  });
  appendIcon(nextBtn.element, "chevron-right", 14);

  navFieldset.append(prevBtn.element, todayBtn.element, nextBtn.element);
  left.append(titleEl, navFieldset);

  const center = document.createElement("div");
  center.className = "event-calendar-header-center";

  const viewSwitcher: VanillaSegmentedControl = mountVanillaSegmentedControl({
    name: "calendar-view",
    ariaLabel: "Calendar view",
    value: state.view,
    unstyled: true,
    className: "event-calendar-view-tabs",
    itemClassName: "event-calendar-view-tab",
    items: VIEW_TABS.map((tab) => ({ value: tab.id, text: tab.label })),
    onValueChange: (next) => {
      if (isCalendarViewId(next) && next !== state.view) {
        callbacks.onSwitchView(next);
      }
    },
  });
  center.appendChild(viewSwitcher.element);

  const right = document.createElement("div");
  right.className = "event-calendar-header-right";

  const searchSlot = document.createElement("div");
  searchSlot.className = "event-calendar-search-slot";

  const searchWrap = document.createElement("div");
  searchWrap.className = "event-calendar-search";
  appendIcon(searchWrap, "search", 13, "event-calendar-search-icon");

  const searchInput: VanillaControl<VanillaInputOptions> = mountVanillaInput({
    ariaLabel: "Filter events",
    value: state.query,
    className: "event-calendar-input event-calendar-filter",
    attributes: { placeholder: "Filter…" },
    onValueChange: (next) => {
      if (next !== state.query) callbacks.onQueryChange(next);
    },
  });
  const handleSearchDom = () => {
    const next = (searchInput.element as HTMLInputElement).value;
    if (next !== state.query) callbacks.onQueryChange(next);
  };
  disposables.addEventListener(searchInput.element, "input", handleSearchDom);
  disposables.addEventListener(searchInput.element, "change", handleSearchDom);
  disposables.addEventListener(searchInput.element, "blur", () => {
    if (state.query.length === 0) callbacks.onSearchOpenChange(false);
  });
  disposables.addEventListener(searchInput.element, "keydown", (event) => {
    if ((event as KeyboardEvent).key === "Escape") {
      event.preventDefault();
      callbacks.onEscapeSearch();
    }
  });
  searchWrap.appendChild(searchInput.element);

  const searchTrigger: VanillaControl<VanillaButtonOptions> =
    mountVanillaButton({
      type: "button",
      ariaLabel: "Filter events",
      className:
        "event-calendar-btn event-calendar-btn-ghost event-calendar-btn-icon",
      onClick: () => callbacks.onSearchOpenChange(true),
    });
  appendIcon(searchTrigger.element, "search", 14);

  const hideDoneToggle: VanillaControl<VanillaToggleOptions> =
    mountVanillaToggle({
      pressed: state.hideDone,
      ariaLabel: "Hide completed events",
      className:
        "event-calendar-btn event-calendar-btn-ghost event-calendar-btn-sm event-calendar-toggle",
      onPressedChange: () => callbacks.onToggleHideDone(),
    });
  setToggleContent(hideDoneToggle.element, state.hideDone);

  const newBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className:
      "event-calendar-btn event-calendar-btn-outline event-calendar-btn-sm",
    onClick: () => callbacks.onNewEvent(),
  });
  appendIcon(newBtn.element, "plus", 14);
  newBtn.element.appendChild(document.createTextNode("New"));

  right.append(searchSlot, hideDoneToggle.element, newBtn.element);
  header.append(left, center, right);

  let renderedSearchOpen: boolean | null = null;
  let renderedHideDone = state.hideDone;

  const syncSearchMode = (force = false) => {
    const showInput = state.searchOpen || state.query.length > 0;
    if (!force && showInput === renderedSearchOpen) return;
    renderedSearchOpen = showInput;
    searchSlot.replaceChildren(showInput ? searchWrap : searchTrigger.element);
  };

  syncSearchMode(true);

  const update = (next: EventCalendarHeaderState): void => {
    if (destroyed) return;
    const prev = state;
    state = { ...next };

    if (next.periodTitle !== prev.periodTitle) {
      titleEl.textContent = next.periodTitle;
    }
    if (next.view !== prev.view) {
      viewSwitcher.update({ value: next.view });
    }
    if (next.query !== prev.query) {
      searchInput.update({ value: next.query });
    }
    syncSearchMode();
    if (next.hideDone !== renderedHideDone) {
      renderedHideDone = next.hideDone;
      hideDoneToggle.update({ pressed: next.hideDone });
      setToggleContent(hideDoneToggle.element, next.hideDone);
    }
  };

  const focusSearch = (): void => {
    if (destroyed) return;
    if (!renderedSearchOpen) {
      renderedSearchOpen = true;
      searchSlot.replaceChildren(searchWrap);
    }
    searchInput.element.focus();
  };

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    disposables.dispose();
    prevBtn.destroy();
    todayBtn.destroy();
    nextBtn.destroy();
    viewSwitcher.destroy();
    searchInput.destroy();
    searchTrigger.destroy();
    hideDoneToggle.destroy();
    newBtn.destroy();
    header.remove();
  };

  return { element: header, update, focusSearch, destroy };
}
