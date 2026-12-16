import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import { CalendarPreview } from "./CalendarPreview";
import type { CalendarModel } from "../types";
const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

const MODEL: CalendarModel = {
  frontmatter: null,
  shell_lines: [],
  prefix: "",
  suffix: "",
  events: [
    {
      uid: "u1",
      title: "Standup",
      start: "2026-10-05T09:30:00",
      allDay: false,
    },
    {
      uid: "u2",
      title: "Release",
      start: "2026-10-21",
      allDay: true,
      status: "COMPLETED",
    },
  ],
};

describe("CalendarPreview", () => {
  beforeEach(() => {
    installViewServices({
      endpoints: { queries: mockQueries() },
    } as unknown as ViewServices);
  });

  afterEach(() => {
    cleanup();
    hostCall.mockReset();
    installViewServices(null);
  });

  it("focuses the event a raw ICS hit line names", async () => {
    hostCall.mockResolvedValue(MODEL);
    // Calendar notes index their raw text, so a hit arrives as an ICS line.
    render(
      <CalendarPreview rawContent="ignored" matchText="SUMMARY:Release" />,
    );

    expect(await screen.findByText("Release")).toBeTruthy();
    expect(screen.getByText("all day")).toBeTruthy();
    // Monday-first weekday header above the grid.
    expect(screen.getByText("Mon")).toBeTruthy();
    expect(screen.getByText("Sun")).toBeTruthy();
  });

  it("reports unreadable notes instead of an empty calendar", async () => {
    hostCall.mockRejectedValue(new Error("boom"));
    render(<CalendarPreview rawContent="not a calendar" />);
    expect(
      await screen.findByText("Failed to read calendar events."),
    ).toBeTruthy();
  });
});
