import { describe, expect, it } from "vitest";
import { cleanCalendarHit, eventFocusFields } from "./event-match";

describe("cleanCalendarHit", () => {
  it("strips the ICS property name", () => {
    expect(cleanCalendarHit("SUMMARY:Standup")).toBe("Standup");
    expect(cleanCalendarHit("DESCRIPTION:Notes, and more")).toBe(
      "Notes, and more",
    );
  });

  it("strips ICS parameters", () => {
    expect(cleanCalendarHit("DTSTART;VALUE=DATE:20261021")).toBe("2026-10-21");
    expect(cleanCalendarHit("DTSTART;TZID=Europe/London:20261005T093000")).toBe(
      "2026-10-05",
    );
  });

  it("unescapes ICS commas and newlines", () => {
    expect(cleanCalendarHit("SUMMARY:A\\, B")).toBe("A, B");
    expect(cleanCalendarHit("DESCRIPTION:line one\\nline two")).toBe(
      "line one line two",
    );
  });

  it("passes plain lines through", () => {
    expect(cleanCalendarHit("- [ ] task")).toBe("- [ ] task");
    expect(cleanCalendarHit(null)).toBe("");
  });
});

describe("eventFocusFields", () => {
  it("lists title, description, day and start", () => {
    expect(
      eventFocusFields({
        uid: "u1",
        title: "Standup",
        start: "2026-10-05T09:30:00",
        allDay: false,
        description: "daily",
      }),
    ).toEqual(["Standup", "daily", "2026-10-05", "2026-10-05T09:30:00"]);
  });

  it("drops empty fields", () => {
    expect(
      eventFocusFields({
        uid: "u2",
        title: "Release",
        start: "2026-10-21",
        allDay: true,
      }),
    ).toEqual(["Release", "2026-10-21", "2026-10-21"]);
  });
});
