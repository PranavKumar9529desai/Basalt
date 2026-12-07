import { describe, expect, it } from "vitest";
import {
  createEventFromDraft,
  deleteEvent,
  draftForCreate,
  EMPTY_DRAFT,
  formatDraftDateInput,
  isDone,
  moveOrResizeEvent,
  normalizePriorityBucket,
  setDraftAllDay,
  toFullCalendarEvents,
  toggleEventDone,
  updateEventFromDraft,
  visibleEvents,
} from "./engine";
import type { CalendarModel } from "../types";

function makeModel(): CalendarModel {
  return {
    frontmatter: "---\ncalendar-plugin: calendar\n---\n",
    events: [
      {
        uid: "a",
        title: "Standup",
        start: "2026-09-26T09:00:00",
        end: "2026-09-26T09:30:00",
        allDay: false,
        description: "Daily sync",
        location: "Zoom",
        linked_note: "Notes/Standup.md",
      },
    ],
    shell_lines: ["VERSION:2.0"],
    prefix: "\n",
    suffix: "",
  };
}

describe("calendar engine", () => {
  it("preserves allDay semantics and converts drafts on toggle", () => {
    const monthDraft = draftForCreate("2026-09-26", true, "2026-09-28");
    expect(monthDraft.allDay).toBe(true);
    expect(formatDraftDateInput(monthDraft, "date")).toBe("2026-09-26");
    expect(formatDraftDateInput(monthDraft, "endDate")).toBe("2026-09-28");

    const timed = setDraftAllDay(monthDraft, false);
    expect(timed.allDay).toBe(false);
    expect(timed.date).toBe("2026-09-26T09:00");
    expect(timed.endDate).toBe("2026-09-28T10:00");

    const backToAllDay = setDraftAllDay(timed, true);
    expect(backToAllDay.allDay).toBe(true);
    expect(backToAllDay.date).toBe("2026-09-26");
  });

  it("normalizes ICS priority 1..9 into High/Medium/Low buckets", () => {
    expect(normalizePriorityBucket(undefined)).toBeUndefined();
    expect(normalizePriorityBucket(2)).toBe(1);
    expect(normalizePriorityBucket(4)).toBe(5);
    expect(normalizePriorityBucket(8)).toBe(9);
  });

  it("creates an event with color, priority, location, and linked note", () => {
    const next = createEventFromDraft(makeModel(), {
      ...EMPTY_DRAFT,
      title: "Launch review",
      date: "2026-09-27T14:30",
      endDate: "2026-09-27T15:15",
      allDay: false,
      color: "teal",
      priority: 1,
      location: "Room 4B",
      linked_note: "Projects/Launch.md",
      description: "Final sign-off",
    });

    expect(next.events).toHaveLength(2);
    const created = next.events[1];
    expect(created.start).toBe("2026-09-27T14:30:00");
    expect(created.end).toBe("2026-09-27T15:15:00");
    expect(created.color).toBe("teal");
    expect(created.priority).toBe(1);
    expect(created.location).toBe("Room 4B");
    expect(created.linked_note).toBe("Projects/Launch.md");
  });

  it("updates an existing event from a draft", () => {
    const next = updateEventFromDraft(makeModel(), "a", {
      ...EMPTY_DRAFT,
      title: "Updated Standup",
      date: "2026-09-26T10:00",
      endDate: "",
      allDay: false,
      color: "amber",
      priority: 5,
      location: "Huddle",
      linked_note: "",
      description: "New notes",
    });

    expect(next.events[0].title).toBe("Updated Standup");
    expect(next.events[0].start).toBe("2026-09-26T10:00:00");
    expect(next.events[0].color).toBe("amber");
    expect(next.events[0].priority).toBe(5);
    expect(next.events[0].linked_note).toBeUndefined();
  });

  it("preserves exact HH:MM:SS and updates allDay on moveOrResizeEvent", () => {
    const start = new Date(2026, 8, 27, 13, 45, 0);
    const end = new Date(2026, 8, 27, 15, 15, 0);
    const moved = moveOrResizeEvent(makeModel(), "a", start, end, false);
    expect(moved.events[0].start).toBe("2026-09-27T13:45:00");
    expect(moved.events[0].end).toBe("2026-09-27T15:15:00");
    expect(moved.events[0].allDay).toBe(false);

    const converted = moveOrResizeEvent(moved, "a", start, null, true);
    expect(converted.events[0].allDay).toBe(true);
    expect(converted.events[0].start).toBe("2026-09-27");
    expect(converted.events[0].end).toBeUndefined();
  });

  it("toggles done, deletes, filters, and projects to FullCalendar events", () => {
    const doneModel = toggleEventDone(makeModel(), "a");
    expect(isDone(doneModel.events[0])).toBe(true);
    expect(visibleEvents(doneModel, "", true)).toHaveLength(0);
    expect(visibleEvents(doneModel, "zoom", false)).toHaveLength(1);
    expect(visibleEvents(doneModel, "standup.md", false)).toHaveLength(1);

    const projected = toFullCalendarEvents(doneModel, "", false);
    expect(projected[0].classNames).toContain("event-calendar-done");

    const reopened = toggleEventDone(doneModel, "a");
    expect(isDone(reopened.events[0])).toBe(false);

    expect(deleteEvent(reopened, "a").events).toHaveLength(0);
  });
});
