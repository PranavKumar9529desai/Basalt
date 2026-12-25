import { describe, expect, it, vi } from "vitest";
import { EMPTY_DRAFT, draftForCreate } from "./lib/engine";
import type { CalendarModel } from "./types";
import { activateCalendarRuntime, calendarRuntimeDescriptor } from "./runtime";

function modelFixture(): CalendarModel {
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
        color: "accent",
      },
      {
        uid: "b",
        title: "Admin",
        start: "2026-09-26",
        allDay: true,
        status: "COMPLETED",
      },
    ],
    shell_lines: ["VERSION:2.0"],
    prefix: "\n",
    suffix: "",
  };
}

describe("calendar runtime activation", () => {
  it("exposes descriptor metadata and filters/projects events", () => {
    expect(calendarRuntimeDescriptor).toMatchObject({
      id: "calendar",
      name: "calendar",
    });
    expect(calendarRuntimeDescriptor.activate).toBe(activateCalendarRuntime);
    const runtime = activateCalendarRuntime({ model: modelFixture() });
    expect(runtime.id).toBe("calendar");
    expect(runtime.getSnapshot()).toEqual({
      query: "",
      hideDone: false,
      eventCount: 2,
      visibleCount: 2,
    });

    runtime.setQuery("standup");
    expect(runtime.visibleEvents().map((event) => event.uid)).toEqual(["a"]);
    runtime.setQuery("");
    runtime.setHideDone(true);
    expect(runtime.visibleEvents().map((event) => event.uid)).toEqual(["a"]);
    const fullCalendar = runtime.toFullCalendarEvents();
    expect(fullCalendar).toHaveLength(1);
    expect(fullCalendar[0]).toMatchObject({
      id: "a",
      title: "Standup",
      backgroundColor: "var(--sat-accent-primary)",
    });

    runtime.controller.setModel(modelFixture());
    runtime.setModel(modelFixture());
    runtime.reset();
    expect(runtime.getSnapshot()).toMatchObject({
      query: "",
      hideDone: false,
      eventCount: 0,
      visibleCount: 0,
    });
    runtime.dispose();
  });

  it("creates, updates, moves, toggles, and deletes events", () => {
    const runtime = activateCalendarRuntime();
    const draft = {
      ...draftForCreate("2026-09-27", false, "2026-09-27T11:00"),
      title: "Launch",
      color: "teal",
      priority: 1,
    };
    expect(draft.date).toBe("2026-09-27T09:00");
    runtime.createEvent({ ...EMPTY_DRAFT, title: "  " });
    expect(runtime.getSnapshot().eventCount).toBe(0);
    runtime.createEvent(draft);
    expect(runtime.getSnapshot().eventCount).toBe(1);
    const uid = runtime.getModel().events[0]!.uid;
    expect(runtime.getModel().events[0]!.start).toBe("2026-09-27T09:00:00");

    runtime.updateEvent(uid, { ...draft, title: "Launch review" });
    expect(runtime.getModel().events[0]!.title).toBe("Launch review");

    const start = new Date(2026, 8, 27, 13, 45, 0);
    const end = new Date(2026, 8, 27, 15, 15, 0);
    runtime.controller.moveOrResizeEvent(uid, start, end, false);
    expect(runtime.getModel().events[0]).toMatchObject({
      start: "2026-09-27T13:45:00",
      end: "2026-09-27T15:15:00",
    });

    expect(runtime.controller.isDone(runtime.getModel().events[0]!)).toBe(false);
    runtime.toggleEventDone(uid);
    expect(runtime.getModel().events[0]!.status).toBe("COMPLETED");
    runtime.deleteEvent(uid);
    expect(runtime.getSnapshot().eventCount).toBe(0);
    runtime.dispose();
  });

  it("computes drafts, priorities, hit cleaning, month grids, and week starts", () => {
    const runtime = activateCalendarRuntime();
    const monthDraft = runtime.controller.draftForCreate(
      "2026-09-26",
      true,
      "2026-09-28",
    );
    expect(runtime.controller.formatDraftDateInput(monthDraft, "date")).toBe(
      "2026-09-26",
    );
    const timed = runtime.controller.setDraftAllDay(monthDraft, false);
    expect(timed.date).toBe("2026-09-26T09:00");
    expect(runtime.controller.normalizePriorityBucket(4)).toBe(5);
    expect(runtime.controller.cleanCalendarHit("SUMMARY:A\\, B")).toBe("A, B");
    expect(
      runtime.controller.eventFocusFields({
        uid: "u",
        title: "Standup",
        start: "2026-10-05T09:30:00",
        allDay: false,
      }),
    ).toContain("2026-10-05");

    const grid = runtime.buildMonthGrid(2026, 9);
    expect(grid.weeks).toHaveLength(5);
    expect(grid.weeks[0]![0]!.iso).toBe("2026-09-28");
    expect(runtime.controller.monthGridForIso("2026-01-05").month).toBe(0);
    expect(runtime.controller.dayKey("2026-09-26T10:00:00")).toBe("2026-09-26");
    expect(runtime.resolveWeekStart("0", "en-US")).toBe(0);
    expect(runtime.controller.resolveWeekStart("auto", "en-US")).toBe(1);
    runtime.dispose();
  });

  it("parses preview content through the injected port and fences dispose", async () => {
    let resolvePreview: ((model: CalendarModel) => void) | undefined;
    const parsePreview = vi.fn(
      (_content: string) =>
        new Promise<CalendarModel>((resolve) => {
          resolvePreview = resolve;
        }),
    );
    const runtime = activateCalendarRuntime({
      parsePreviewPort: { parsePreview },
    });
    const pending = runtime.parsePreview("calendar text");
    expect(parsePreview).toHaveBeenCalledWith("calendar text");
    resolvePreview?.(modelFixture());
    await expect(pending).resolves.toEqual(modelFixture());
    expect(runtime.getSnapshot().eventCount).toBe(2);

    runtime.dispose();
    expect(runtime.createEvent({ ...EMPTY_DRAFT, title: "Ignored" }).events).toHaveLength(0);
    await expect(runtime.parsePreview("again")).resolves.toBeUndefined();
    expect(parsePreview).toHaveBeenCalledTimes(1);
  });
});
