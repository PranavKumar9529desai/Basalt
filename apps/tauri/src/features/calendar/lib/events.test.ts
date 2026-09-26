import { describe, expect, it } from "vitest";
import { addEvent, createEvent, deleteEvent, editEvent, moveEvent } from "./events";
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
});
