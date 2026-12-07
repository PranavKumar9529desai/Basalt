/**
 * Header bar for the Full Calendar leaf: period navigation, view switcher,
 * expandable event filter, done toggle, and new-event trigger.
 */

import type { RefObject } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Icon } from "@workspace/ui/components/icons";
import { Input } from "@workspace/ui/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/ui/tabs";

export type CalendarViewId =
  | "dayGridMonth"
  | "timeGridWeek"
  | "timeGridDay"
  | "listWeek";

const VIEW_TABS: { id: CalendarViewId; label: string }[] = [
  { id: "dayGridMonth", label: "Month" },
  { id: "timeGridWeek", label: "Week" },
  { id: "timeGridDay", label: "Day" },
  { id: "listWeek", label: "Events" },
];

export interface EventCalendarHeaderProps {
  periodTitle: string;
  view: CalendarViewId;
  query: string;
  searchOpen: boolean;
  hideDone: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
  onPrev: () => void;
  onToday: () => void;
  onNext: () => void;
  onSwitchView: (next: CalendarViewId) => void;
  onQueryChange: (next: string) => void;
  onSearchOpenChange: (open: boolean) => void;
  onEscapeSearch: () => void;
  onToggleHideDone: () => void;
  onNewEvent: () => void;
}

export function EventCalendarHeader({
  periodTitle,
  view,
  query,
  searchOpen,
  hideDone,
  searchRef,
  onPrev,
  onToday,
  onNext,
  onSwitchView,
  onQueryChange,
  onSearchOpenChange,
  onEscapeSearch,
  onToggleHideDone,
  onNewEvent,
}: EventCalendarHeaderProps) {
  return (
    <header className="event-calendar-header">
      <div className="event-calendar-header-left">
        <h2 className="event-calendar-title sat-type-title">{periodTitle}</h2>
        <fieldset
          className="event-calendar-nav m-0 p-0"
          aria-label="Calendar navigation"
        >
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="event-calendar-nav-btn"
            aria-label="Previous period"
            onClick={onPrev}
          >
            <Icon name="chevron-left" size={14} />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="event-calendar-nav-btn event-calendar-nav-today"
            onClick={onToday}
          >
            Today
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="event-calendar-nav-btn"
            aria-label="Next period"
            onClick={onNext}
          >
            <Icon name="chevron-right" size={14} />
          </Button>
        </fieldset>
      </div>

      <div className="event-calendar-header-center">
        <Tabs
          value={view}
          onValueChange={(v) => onSwitchView(v as CalendarViewId)}
        >
          <TabsList className="event-calendar-view-tabs">
            {VIEW_TABS.map((t) => (
              <TabsTrigger
                key={t.id}
                value={t.id}
                className="event-calendar-view-tab"
              >
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div className="event-calendar-header-right">
        {searchOpen || query.length > 0 ? (
          <div className="event-calendar-search">
            <Icon
              name="search"
              size={13}
              className="event-calendar-search-icon"
            />
            <Input
              ref={searchRef}
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              onBlur={() => {
                if (query.length === 0) onSearchOpenChange(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") onEscapeSearch();
              }}
              placeholder="Filter…"
              className="event-calendar-filter"
              aria-label="Filter events"
            />
          </div>
        ) : (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="Filter events"
            onClick={() => onSearchOpenChange(true)}
          >
            <Icon name="search" size={14} />
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant={hideDone ? "secondary" : "ghost"}
          aria-pressed={hideDone}
          aria-label="Hide completed events"
          onClick={onToggleHideDone}
        >
          <Icon name={hideDone ? "check" : "checkbox"} size={14} />
          Done
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onNewEvent}>
          <Icon name="plus" size={14} />
          New
        </Button>
      </div>
    </header>
  );
}
