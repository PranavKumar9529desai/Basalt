import { describe, expect, it } from "vitest";
import {
  addEvent,
  createEvent,
  deleteEvent,
  editEvent,
  isDone,
  moveEvent,
  setColor,
  setDone,
  toggleDone,
  visibleEvents,
} from "./events";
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
        description: "",
      },
    ],
    shell_lines: ["VERSION:2.0"],
    prefix: "\n",
    suffix: "",
  };
}

describe("calendar event ops", () => {
  it("adds a created event immutably", () => {
    const model = makeModel();
    const event = createEvent({ title: "Sync", start: "2026-09-27T10:00:00" });
    expect(event.uid).not.toBe("");
    const next = addEvent(model, event);
    expect(next.events).toHaveLength(2);
    expect(model.events).toHaveLength(1);
  });

  it("moves an event's time", () => {
    const next = moveEvent(makeModel(), "a", { start: "2026-09-27T09:00:00" });
    expect(next.events[0].start).toBe("2026-09-27T09:00:00");
    expect(next.events[0].title).toBe("Standup");
  });

  it("edits title and description", () => {
    const next = editEvent(makeModel(), "a", { title: "New", description: "x" });
    expect(next.events[0].title).toBe("New");
    expect(next.events[0].description).toBe("x");
  });

  it("deletes by uid", () => {
    const next = deleteEvent(makeModel(), "a");
    expect(next.events).toHaveLength(0);
  });

  it("marks done and back, immutably", () => {
    const model = makeModel();
    const done = setDone(model, "a", true);
    expect(isDone(done.events[0])).toBe(true);
    expect(isDone(model.events[0])).toBe(false);
    expect(done.events[0].status).toBe("COMPLETED");
    expect(toggleDone(done, "a").events[0].status).toBe("CONFIRMED");
  });

  it("sets and clears an event color", () => {
    const colored = setColor(makeModel(), "a", "teal");
    expect(colored.events[0].color).toBe("teal");
    expect(setColor(colored, "a", undefined).events[0].color).toBeUndefined();
  });

  it("filters by title/description and hides done", () => {
    const model = setDone(makeModel(), "a", true);
    expect(visibleEvents(model, "", false)).toHaveLength(1);
    expect(visibleEvents(model, "", true)).toHaveLength(0);
    const open = setDone(model, "a", false);
    expect(visibleEvents(open, "stand", false)).toHaveLength(1);
    expect(visibleEvents(open, "zzz", false)).toHaveLength(0);
  });
});
