import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEndpointTables } from "@workspace/platform";
import { installViewServices, type ViewServices } from "@workspace/views";
import { Button } from "@workspace/ui/components/ui/button";
import type { CalendarModel } from "../types";
import { EventCalendarView } from "./EventCalendarView";

const mocks = vi.hoisted(() => ({
  read_calendar: vi.fn(),
  read_calendar_with_rev: vi.fn(),
  save_calendar: vi.fn(),
}));

function fakeEndpoints() {
  return createEndpointTables({
    send: async (command: string, args?: unknown) => {
      switch (command) {
        case "read_calendar":
          return { ok: true, value: await mocks.read_calendar(args) };
        case "read_calendar_with_rev":
          return { ok: true, value: await mocks.read_calendar_with_rev(args) };
        case "save_calendar":
          return { ok: true, value: await mocks.save_calendar(args) };
        default:
          return { ok: true, value: undefined };
      }
    },
    sendBinary: async () => ({ ok: true, value: new Uint8Array() }),
    sendBytes: async () => ({ ok: true, value: undefined }),
    attachPort: () => {},
    shutdown: () => {},
    advanceGeneration: () => 0,
    adoptGeneration: () => {},
    snapshotGeneration: () => 0,
    pendingCount: 0,
    droppedFrames: 0,
  } as never);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function currentMonthIso(day: number, time?: string): string {
  const now = new Date();
  const base = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(day)}`;
  return time ? `${base}T${time}` : base;
}

function sampleModel(): CalendarModel {
  return {
    frontmatter: "---\ncalendar-plugin: calendar\n---\n",
    events: [
      {
        uid: "ev-1",
        title: "Design sync",
        start: currentMonthIso(15, "10:00:00"),
        end: currentMonthIso(15, "11:00:00"),
        allDay: false,
        priority: 2,
        description: "Review calendar",
      },
      {
        uid: "ev-2",
        title: "Shipped item",
        start: currentMonthIso(14),
        allDay: true,
        status: "COMPLETED",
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

describe("EventCalendarView (real @fullcalendar/core)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installViewServices({
      endpoints: fakeEndpoints(),
      showNotice: vi.fn(),
    } as unknown as ViewServices);
    mocks.read_calendar.mockResolvedValue(sampleModel());
    mocks.read_calendar_with_rev.mockResolvedValue({
      model: sampleModel(),
      rev: "rev-1",
    });
    mocks.save_calendar.mockResolvedValue("rev-2");
  });

  afterEach(() => {
    cleanup();
  });

  it("transitions from loading to loaded and renders FullCalendar grid", async () => {
    const { container } = render(<EventCalendarView tab={TAB} leafId="leaf-1" />);
    expect(screen.getByText("Loading calendar…")).toBeTruthy();

    await screen.findByText("Design sync");
    expect(container.querySelector(".fc")).toBeTruthy();
    expect(container.querySelector(".fc-daygrid")).toBeTruthy();
  });

  it("creates, edits, toggles done, filters, switches views, and deletes events with persisted saves", async () => {
    const { container } = render(<EventCalendarView tab={TAB} leafId="leaf-1" />);
    await screen.findByText("Design sync");

    // Switch through Week, Day, Events, and back to Month views
    fireEvent.click(screen.getByRole("radio", { name: "Week" }));
    await waitFor(() => expect(container.querySelector(".fc-timegrid")).toBeTruthy());
    fireEvent.click(screen.getByRole("radio", { name: "Day" }));
    await waitFor(() => expect(container.querySelector(".fc-timeGridDay-view")).toBeTruthy());
    fireEvent.click(screen.getByRole("radio", { name: "Events" }));
    await waitFor(() => expect(container.querySelector(".fc-list")).toBeTruthy());
    fireEvent.click(screen.getByRole("radio", { name: "Month" }));
    await waitFor(() => expect(container.querySelector(".fc-daygrid")).toBeTruthy());

    // Create via header New button with color, priority, location, and date in current month
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Release prep" },
    });
    fireEvent.change(screen.getByLabelText("Starts"), {
      target: { value: currentMonthIso(16, "09:00") },
    });
    fireEvent.click(screen.getByRole("button", { name: "Teal" }));
    fireEvent.click(screen.getByRole("radio", { name: "High" }));
    fireEvent.change(screen.getByLabelText("Location"), {
      target: { value: "HQ" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    await screen.findByText("Release prep");
    await waitFor(() => expect(mocks.save_calendar).toHaveBeenCalled(), {
      timeout: 1500,
    });
    expect(mocks.save_calendar.mock.calls[0]?.[0]).toMatchObject({
      path: TAB.path,
      expected_rev: "rev-1",
      force: false,
    });
    const createdModel = mocks.save_calendar.mock.calls.at(-1)?.[0].model;
    const created = createdModel.events.find(
      (e: { title: string }) => e.title === "Release prep",
    );
    expect(created.color).toBe("teal");
    expect(created.priority).toBe(1);
    expect(created.location).toBe("HQ");
    expect(created.allDay).toBe(false);

    // Filter + hide done
    fireEvent.click(
      screen.getByRole("button", { name: "Hide completed events" }),
    );
    await waitFor(() => expect(screen.queryByText("Shipped item")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Filter events" }));
    fireEvent.change(screen.getByLabelText("Filter events"), {
      target: { value: "Design" },
    });
    await waitFor(() => expect(screen.queryByText("Release prep")).toBeNull());
    fireEvent.change(screen.getByLabelText("Filter events"), {
      target: { value: "" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Hide completed events" }),
    );
    await screen.findByText("Shipped item");

    // Edit existing event (priority 2 maps to High), toggle done, then delete
    fireEvent.click(screen.getByText("Design sync"));
    expect(
      screen.getByRole("radio", { name: "High" }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await screen.findByRole("button", { name: "Mark not done" });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Design sync v2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Design sync v2");

    fireEvent.click(screen.getByText("Design sync v2"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => {
      expect(screen.queryByText("Design sync v2")).toBeNull();
    });
  });

  it("surfaces a save conflict and resolves it with keep-mine", async () => {
    mocks.save_calendar.mockRejectedValueOnce(
      Object.assign(new Error("stale write"), { code: "conflict" }),
    );
    render(<EventCalendarView tab={TAB} leafId="leaf-1" />);
    await screen.findByText("Design sync");

    fireEvent.click(screen.getByRole("button", { name: "New" }));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Conflicted event" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    await screen.findByText(/File changed externally/);
    fireEvent.click(screen.getByRole("button", { name: "Keep mine" }));

    await waitFor(() =>
      expect(mocks.save_calendar).toHaveBeenLastCalledWith(
        expect.objectContaining({ force: true, expected_rev: "rev-1" }),
      ),
    );
    await waitFor(() =>
      expect(screen.queryByText(/File changed externally/)).toBeNull(),
    );
  });

  it("resets transient dialog state when the same leaf navigates to another calendar", async () => {
    const view = render(<EventCalendarView tab={TAB} leafId="leaf-1" />);
    await screen.findByText("Design sync");

    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(await screen.findByLabelText("Title")).toBeTruthy();

    view.rerender(
      <EventCalendarView
        tab={{
          ...TAB,
          path: "Calendars/Personal.md",
          title: "Personal",
          docEpoch: 2,
        }}
        leafId="leaf-1"
      />,
    );
    await waitFor(() => expect(screen.queryByLabelText("Title")).toBeNull());
    expect(await screen.findByText("Design sync")).toBeTruthy();
  });

  it("scopes keyboard shortcuts away from outside focus, contenteditable, and dialogs", async () => {
    render(
      <div>
        <Button type="button">Outside</Button>
        <div contentEditable suppressContentEditableWarning>
          Editor
        </div>
        <EventCalendarView tab={TAB} leafId="leaf-1" />
      </div>,
    );
    await screen.findByText("Design sync");

    const hideBtn = screen.getByRole("button", {
      name: "Hide completed events",
    });

    const outside = screen.getByRole("button", { name: "Outside" });
    outside.focus();
    fireEvent.keyDown(outside, { key: "h" });
    expect(hideBtn.getAttribute("aria-pressed")).toBe("false");

    const newBtn = screen.getByRole("button", { name: "New" });
    newBtn.focus();
    fireEvent.keyDown(newBtn, { key: "h" });
    await waitFor(() => {
      expect(hideBtn.getAttribute("aria-pressed")).toBe("true");
    });

    // Opening dialog suppresses leaf shortcuts while typing
    fireEvent.click(newBtn);
    const titleInput = await screen.findByLabelText("Title");
    fireEvent.keyDown(titleInput, { key: "h" });
    expect(hideBtn.getAttribute("aria-pressed")).toBe("true");
  });
});
