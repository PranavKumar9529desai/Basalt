import { describe, expect, it } from "vitest";
import { expandPeriodicTemplate } from "../expand";

describe("expandPeriodicTemplate", () => {
  it("expands title variable", () => {
    const result = expandPeriodicTemplate("Note: {{title}}", {
      period: "daily",
      anchorDate: new Date(2026, 9, 7),
      title: "My Note",
    });
    expect(result).toBe("Note: My Note");
  });

  it("expands date variable with default format", () => {
    const result = expandPeriodicTemplate("Date: {{date}}", {
      period: "daily",
      anchorDate: new Date(2026, 9, 7),
    });
    expect(result).toBe("Date: 2026-10-07");
  });

  it("expands date variable with custom format", () => {
    const result = expandPeriodicTemplate("Date: {{date:YYYY/MM/DD}}", {
      period: "daily",
      anchorDate: new Date(2026, 9, 7),
    });
    expect(result).toBe("Date: 2026/10/07");
  });

  it("expands time variable", () => {
    const result = expandPeriodicTemplate("Time: {{time}}", {
      period: "daily",
      anchorDate: new Date(2026, 9, 7, 14, 30),
    });
    expect(result).toBe("Time: 14:30");
  });

  it("expands {{monday:YYYY-MM-DD}} relative to Wednesday anchor", () => {
    const result = expandPeriodicTemplate("Mon: {{monday:YYYY-MM-DD}}", {
      period: "weekly",
      anchorDate: new Date(2026, 9, 7), // Wednesday
    });
    expect(result).toBe("Mon: 2026-10-05");
  });

  it("expands {{sunday:YYYY-MM-DD}} relative to Wednesday anchor", () => {
    const result = expandPeriodicTemplate("Sun: {{sunday:YYYY-MM-DD}}", {
      period: "weekly",
      anchorDate: new Date(2026, 9, 7),
    });
    expect(result).toBe("Sun: 2026-10-11");
  });

  it("expands all day-of-week variables relative to anchor", () => {
    const result = expandPeriodicTemplate(
      "{{monday:YYYY-MM-DD}},{{tuesday:YYYY-MM-DD}},{{wednesday:YYYY-MM-DD}},{{thursday:YYYY-MM-DD}},{{friday:YYYY-MM-DD}},{{saturday:YYYY-MM-DD}},{{sunday:YYYY-MM-DD}}",
      {
        period: "weekly",
        anchorDate: new Date(2026, 9, 7),
      },
    );
    expect(result).toBe(
      "2026-10-05,2026-10-06,2026-10-07,2026-10-08,2026-10-09,2026-10-10,2026-10-11",
    );
  });

  it("handles Sunday-first week start", () => {
    const result = expandPeriodicTemplate("Mon: {{monday:YYYY-MM-DD}}", {
      period: "weekly",
      anchorDate: new Date(2026, 9, 7), // Wednesday
      weekStartDay: 0, // Sunday start
    });
    expect(result).toBe("Mon: 2026-10-05");
  });

  it("day-of-week variables respect weekStartDay for Sunday-anchored weeks", () => {
    const result = expandPeriodicTemplate("Sun: {{sunday:YYYY-MM-DD}}", {
      period: "weekly",
      anchorDate: new Date(2026, 9, 7),
      weekStartDay: 0,
    });
    expect(result).toBe("Sun: 2026-10-04");
  });

  it("is case-insensitive for day names", () => {
    const result = expandPeriodicTemplate("{{Monday:YYYY-MM-DD}}", {
      period: "weekly",
      anchorDate: new Date(2026, 9, 7),
    });
    expect(result).toBe("2026-10-05");
  });

  it("handles multiple variables in one template", () => {
    const result = expandPeriodicTemplate(
      "Title: {{title}}\nDate: {{date}}\nMonday: {{monday:YYYY-MM-DD}}",
      {
        period: "weekly",
        anchorDate: new Date(2026, 9, 7),
        title: "Week 37",
      },
    );
    expect(result).toContain("Title: Week 37");
    expect(result).toContain("Date: 2026-10-07");
    expect(result).toContain("Monday: 2026-10-05");
  });

  it("passes through unknown variables unchanged", () => {
    const result = expandPeriodicTemplate("Unknown: {{unknown}}", {
      period: "daily",
      anchorDate: new Date(2026, 9, 7),
    });
    expect(result).toBe("Unknown: {{unknown}}");
  });
});
