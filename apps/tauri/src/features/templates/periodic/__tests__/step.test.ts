import { describe, expect, it } from "vitest";
import {
  stepDate,
  getWeekStart,
  getRelativeDayOfWeek,
  parsePeriodicFilename,
  findNextChronologicalNote,
  findPrevChronologicalNote,
} from "../step";

describe("stepDate", () => {
  it("steps daily by ±n days", () => {
    expect(stepDate(new Date(2026, 0, 15), "daily", 1).getDate()).toBe(16);
    expect(stepDate(new Date(2026, 0, 15), "daily", -1).getDate()).toBe(14);
  });

  it("steps weekly by ±7 days", () => {
    const step = stepDate(new Date(2026, 0, 15), "weekly", 1);
    expect(step.getDate()).toBe(22);
    expect(step.getMonth()).toBe(0);
  });

  it("steps monthly with end-of-month clamping", () => {
    const next = stepDate(new Date(2025, 0, 31), "monthly", 1);
    expect(next.getMonth()).toBe(1);
    expect(next.getDate()).toBe(28);

    const leap = stepDate(new Date(2024, 0, 31), "monthly", 1);
    expect(leap.getMonth()).toBe(1);
    expect(leap.getDate()).toBe(29);

    const prev = stepDate(new Date(2025, 2, 31), "monthly", -1);
    expect(prev.getMonth()).toBe(1);
    expect(prev.getDate()).toBe(28);
  });

  it("steps quarterly by ±3 months with clamping", () => {
    const next = stepDate(new Date(2026, 0, 31), "quarterly", 1);
    expect(next.getMonth()).toBe(3);
    expect(next.getDate()).toBe(30);
  });

  it("steps yearly preserving month and handling leap years", () => {
    const next = stepDate(new Date(2024, 1, 29), "yearly", 1);
    expect(next.getFullYear()).toBe(2025);
    expect(next.getMonth()).toBe(1);
    expect(next.getDate()).toBe(28);

    const back = stepDate(new Date(2025, 1, 28), "yearly", -1);
    expect(back.getFullYear()).toBe(2024);
    expect(back.getMonth()).toBe(1);
    expect(back.getDate()).toBe(28);
  });
});

describe("getWeekStart", () => {
  it("returns Monday for a Wednesday anchor (default)", () => {
    const ws = getWeekStart(new Date(2026, 9, 7)); // Oct 7, 2026 is Wednesday
    expect(ws.getDay()).toBe(1);
    expect(ws.getDate()).toBe(5);
  });

  it("respects custom weekStartDay (Sunday = 0)", () => {
    const ws = getWeekStart(new Date(2026, 9, 7), 0);
    expect(ws.getDay()).toBe(0);
    expect(ws.getDate()).toBe(4);
  });
});

describe("getRelativeDayOfWeek", () => {
  it("calculates Monday relative to Wednesday anchor", () => {
    const mon = getRelativeDayOfWeek(new Date(2026, 9, 7), 1, 1);
    expect(mon.getDate()).toBe(5);
    expect(mon.getDay()).toBe(1);
  });

  it("calculates Sunday relative to Wednesday anchor", () => {
    const sun = getRelativeDayOfWeek(new Date(2026, 9, 7), 0, 1);
    expect(sun.getDate()).toBe(11);
    expect(sun.getDay()).toBe(0);
  });

  it("spans full week correctly Monday..Sunday", () => {
    const anchor = new Date(2026, 9, 7);
    const dates = [1, 2, 3, 4, 5, 6, 0].map((d) =>
      getRelativeDayOfWeek(anchor, d, 1).getTime(),
    );
    for (let i = 1; i < dates.length; i++) {
      expect(dates[i]).toBeGreaterThan(dates[i - 1]);
    }
  });
});

describe("parsePeriodicFilename", () => {
  it("parses daily format", () => {
    const d = parsePeriodicFilename("2026-09-07", "YYYY-MM-DD");
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(8);
    expect(d?.getDate()).toBe(7);
  });

  it("parses weekly format gggg-[W]ww", () => {
    const d = parsePeriodicFilename("2026-W37", "gggg-[W]ww");
    expect(d).not.toBeNull();
    // Oct 7, 2026 should be in W37
    const check = parsePeriodicFilename("2026-W37", "gggg-[W]ww");
    expect(check?.getDate()).toBeGreaterThanOrEqual(5);
    expect(check?.getDate()).toBeLessThanOrEqual(11);
  });

  it("parses monthly format YYYY-MM", () => {
    const d = parsePeriodicFilename("2026-09", "YYYY-MM");
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(8);
  });

  it("parses quarterly format YYYY-[Q]Q", () => {
    const d = parsePeriodicFilename("2026-Q3", "YYYY-[Q]Q");
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(6);
  });

  it("parses yearly format YYYY", () => {
    const d = parsePeriodicFilename("2026", "YYYY");
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(0);
  });

  it("returns null for non-matching filenames", () => {
    expect(parsePeriodicFilename("not-a-date", "YYYY-MM-DD")).toBeNull();
    expect(parsePeriodicFilename("random.md", "gggg-[W]ww")).toBeNull();
  });
});

describe("findNextChronologicalNote", () => {
  const notes = [
    { path: "a", date: new Date(2026, 0, 1) },
    { path: "b", date: new Date(2026, 0, 15) },
    { path: "c", date: new Date(2026, 1, 1) },
  ];

  it("finds the first note after currentDate", () => {
    const next = findNextChronologicalNote(notes, new Date(2026, 0, 10));
    expect(next?.path).toBe("b");
  });

  it("returns null when at the end", () => {
    expect(findNextChronologicalNote(notes, new Date(2026, 1, 1))).toBeNull();
  });
});

describe("findPrevChronologicalNote", () => {
  const notes = [
    { path: "a", date: new Date(2026, 0, 1) },
    { path: "b", date: new Date(2026, 0, 15) },
    { path: "c", date: new Date(2026, 1, 1) },
  ];

  it("finds the last note before currentDate", () => {
    const prev = findPrevChronologicalNote(notes, new Date(2026, 0, 20));
    expect(prev?.path).toBe("b");
  });

  it("returns null when at the beginning", () => {
    expect(findPrevChronologicalNote(notes, new Date(2026, 0, 1))).toBeNull();
  });
});
