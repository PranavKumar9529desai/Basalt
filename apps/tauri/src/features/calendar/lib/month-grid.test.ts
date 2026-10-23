import { describe, expect, it } from "vitest";
import { buildMonthGrid, dayKey, monthGridForIso } from "./month-grid";

describe("buildMonthGrid", () => {
  it("pads October 2026 (starts Thursday) with Monday-first lead days", () => {
    const grid = buildMonthGrid(2026, 9);
    expect(grid.weeks).toHaveLength(5);
    expect(grid.weeks[0]![0]).toEqual({
      iso: "2026-09-28",
      day: 28,
      inMonth: false,
    });
    expect(grid.weeks[0]![3]).toEqual({
      iso: "2026-10-01",
      day: 1,
      inMonth: true,
    });
    expect(grid.weeks[4]![6]!.iso).toBe("2026-11-01");
  });

  it("fits a 28-day February that starts on Monday into four weeks", () => {
    const grid = buildMonthGrid(2027, 1);
    expect(grid.weeks).toHaveLength(4);
    expect(grid.weeks[0]![0]!.iso).toBe("2027-02-01");
    expect(grid.weeks[3]![6]!.iso).toBe("2027-02-28");
  });

  it("handles a leap February", () => {
    const grid = buildMonthGrid(2028, 1);
    const inMonth = grid.weeks.flat().filter((day) => day.inMonth);
    expect(inMonth).toHaveLength(29);
    expect(inMonth[inMonth.length - 1]!.iso).toBe("2028-02-29");
  });

  it("labels the month", () => {
    expect(buildMonthGrid(2026, 9).label).toContain("2026");
  });
});

describe("monthGridForIso", () => {
  it("picks the month of an ISO timestamp", () => {
    expect(monthGridForIso("2026-09-26T10:00:00").month).toBe(8);
  });

  it("falls back to the current month when there is no date", () => {
    const now = new Date();
    expect(monthGridForIso(null).month).toBe(now.getUTCMonth());
  });

  it("picks the month of a bare date", () => {
    expect(monthGridForIso("2026-01-05").month).toBe(0);
  });
});

describe("dayKey", () => {
  it("takes the date part of a timestamp or date", () => {
    expect(dayKey("2026-09-26T10:00:00")).toBe("2026-09-26");
    expect(dayKey("2026-09-26")).toBe("2026-09-26");
  });
});
