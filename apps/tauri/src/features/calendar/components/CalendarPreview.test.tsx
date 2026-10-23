import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CalendarPreview } from "./CalendarPreview";
import type { CalendarModel } from "../types";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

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
  afterEach(() => {
    cleanup();
    invoke.mockReset();
  });

  it("focuses the event a raw ICS hit line names", async () => {
    invoke.mockResolvedValue(MODEL);
    // Calendar notes index their raw text, so a hit arrives as an ICS line.
    render(<CalendarPreview rawContent="ignored" matchText="SUMMARY:Release" />);

    expect(await screen.findByText(/2 events/)).toBeTruthy();
    expect(screen.getByText("2026-10-21")).toBeTruthy();
    expect(screen.getByText("Release")).toBeTruthy();
    expect(screen.getByText("all day")).toBeTruthy();
    // Monday-first weekday header above the grid.
    expect(screen.getByText("Mon")).toBeTruthy();
    expect(screen.getByText("Sun")).toBeTruthy();
  });

  it("reports unreadable notes instead of an empty calendar", async () => {
    invoke.mockRejectedValue(new Error("boom"));
    render(<CalendarPreview rawContent="not a calendar" />);
    expect(await screen.findByText("Failed to read calendar events.")).toBeTruthy();
  });
});
