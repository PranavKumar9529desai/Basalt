import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "@workspace/ui/components/ui/button";
import type { CalendarModel } from "../types";

const mocks = vi.hoisted(() => ({
  read_calendar: vi.fn(),
  save_calendar: vi.fn(),
}));

vi.mock("@workspace/platform", () => ({
  expectSuccess: <T,>(r: { ok: true; data: T } | { ok: false; error: string }) => {
    if (r && typeof r === "object" && "ok" in r) {
      if (!r.ok) throw new Error(r.error);
      return r.data;
    }
    return r;
  },
  queries: {
    read_calendar: mocks.read_calendar,
    save_calendar: mocks.save_calendar,
  },
}));

vi.mock("@fullcalendar/react", () => ({
  default: function MockFullCalendar(props: {
    events?: Array<{ id: string; title: string }>;
    eventClick?: (arg: { event: { id: string } }) => void;
    dateClick?: (arg: { dateStr: string; allDay: boolean }) => void;
  }) {
    return (
      <div data-testid="mock-fullcalendar">
        <Button
          type="button"
          onClick={() =>
            props.dateClick?.({ dateStr: "2026-09-27", allDay: true })
          }
        >
          Pick day
        </Button>
        {(props.events ?? []).map((e) => (
          <Button
            key={e.id}
            type="button"
            onClick={() => props.eventClick?.({ event: { id: e.id } })}
          >
            {e.title}
          </Button>
        ))}
      </div>
    );
  },
}));

import { EventCalendarView } from "./EventCalendarView";

function sampleModel(): CalendarModel {
  return {
    frontmatter: "---\ncalendar-plugin: calendar\n---\n",
    events: [
      {
        uid: "ev-1",
        title: "Design sync",
        start: "2026-09-26T10:00:00",
        end: "2026-09-26T11:00:00",
        allDay: false,
        description: "Review calendar",
      },
    ],
    shell_lines: ["VERSION:2.0"],
    prefix: "\n",
    suffix: "",
  };
}

const TAB = {
  id: "tab-cal",
  path: "Calendars/Work.md",
  title: "Work",
  viewType: "calendar",
};

describe("EventCalendarView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.read_calendar.mockResolvedValue({ ok: true, data: sampleModel() });
    mocks.save_calendar.mockResolvedValue({ ok: true, data: undefined });
  });

  afterEach(() => {
    cleanup();
  });

  it("transitions from loading to loaded without Rules-of-Hooks crashes", async () => {
    render(<EventCalendarView tab={TAB} paneId="pane-1" />);
    expect(screen.getByText("Loading calendar…")).toBeTruthy();

    await screen.findByText("Design sync");
    expect(screen.getByTestId("mock-fullcalendar")).toBeTruthy();
  });

  it("creates an event with color and priority and saves it", async () => {
    render(<EventCalendarView tab={TAB} paneId="pane-1" />);
    await screen.findByText("Design sync");

    fireEvent.click(screen.getByText("Pick day"));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Release prep" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Teal" }));
    fireEvent.click(screen.getByRole("button", { name: "High" }));
    fireEvent.change(screen.getByLabelText("Location"), {
      target: { value: "HQ" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    await screen.findByText("Release prep");
    await waitFor(
      () => {
        expect(mocks.save_calendar).toHaveBeenCalled();
      },
      { timeout: 1500 },
    );

    const lastCall =
      mocks.save_calendar.mock.calls[mocks.save_calendar.mock.calls.length - 1][0];
    const created = lastCall.model.events.find(
      (e: { title: string }) => e.title === "Release prep",
    );
    expect(created).toBeDefined();
    expect(created.color).toBe("teal");
    expect(created.priority).toBe(1);
    expect(created.location).toBe("HQ");
    expect(created.allDay).toBe(true);
  });

  it("updates dialog button immediately when toggling done", async () => {
    render(<EventCalendarView tab={TAB} paneId="pane-1" />);
    await screen.findByText("Design sync");

    fireEvent.click(screen.getByText("Design sync"));
    const toggleBtn = await screen.findByRole("button", { name: "Mark done" });
    fireEvent.click(toggleBtn);

    await screen.findByRole("button", { name: "Mark not done" });
  });

  it("scopes keyboard shortcuts to when the calendar leaf holds focus", async () => {
    render(
      <div>
        <Button type="button">Outside</Button>
        <EventCalendarView tab={TAB} paneId="pane-1" />
      </div>,
    );
    await screen.findByText("Design sync");

    const outside = screen.getByRole("button", { name: "Outside" });
    outside.focus();
    fireEvent.keyDown(outside, { key: "h" });
    expect(
      (
        screen.getByRole("button", { name: "Hide completed events" }) as HTMLElement
      ).getAttribute("aria-pressed"),
    ).toBe("false");

    const inside = screen.getByRole("button", { name: "Pick day" });
    inside.focus();
    fireEvent.keyDown(inside, { key: "h" });
    await waitFor(() => {
      expect(
        (
          screen.getByRole("button", { name: "Hide completed events" }) as HTMLElement
        ).getAttribute("aria-pressed"),
      ).toBe("true");
    });
  });
});
