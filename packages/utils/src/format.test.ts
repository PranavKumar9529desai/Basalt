import { describe, expect, it } from "vitest";
import {
  formatAbsoluteTimestamp,
  formatRelativeTimestamp,
  formatSize,
} from "./format";

describe("formatSize", () => {
  it("formats bytes, kilobytes, and megabytes", () => {
    expect(formatSize(500)).toBe("500 B");
    expect(formatSize(2048)).toBe("2.0 KB");
    expect(formatSize(1024 * 1024 * 5)).toBe("5.0 MB");
  });
});

describe("formatRelativeTimestamp", () => {
  const ref = new Date(2026, 8, 7, 15, 30, 0); // Mon Sep 07 2026 15:30:00

  it("returns fallback for 0 or null", () => {
    expect(formatRelativeTimestamp(0)).toBe("Never");
    expect(formatRelativeTimestamp(null, { fallback: "Unknown" })).toBe("Unknown");
  });

  it("formats today timestamp with time", () => {
    const today = new Date(2026, 8, 7, 10, 15, 30);
    const result = formatRelativeTimestamp(today, { referenceDate: ref });
    expect(result).toMatch(/^Today at /);
  });

  it("formats yesterday timestamp", () => {
    const yesterday = new Date(2026, 8, 6, 14, 0, 0);
    const result = formatRelativeTimestamp(yesterday, { referenceDate: ref });
    expect(result).toMatch(/^Yesterday at /);
  });

  it("formats earlier date with date and time", () => {
    const older = new Date(2026, 7, 1, 9, 0, 0);
    const result = formatRelativeTimestamp(older, { referenceDate: ref });
    expect(result).toContain("Aug 1");
    expect(result).toContain("•");
  });

  it("handles unix seconds timestamps correctly", () => {
    const seconds = Math.floor(ref.getTime() / 1000);
    const result = formatRelativeTimestamp(seconds, { referenceDate: ref });
    expect(result).toMatch(/^Today at /);
  });
});

describe("formatAbsoluteTimestamp", () => {
  it("formats an absolute date with weekday, year and time", () => {
    const stamp = new Date(2026, 10, 18, 18, 54).getTime();
    expect(formatAbsoluteTimestamp(stamp)).toMatch(
      /Wed.*Nov.*18.*2026.*6:54/i,
    );
  });

  it("accepts seconds and falls back for empty values", () => {
    const seconds = Math.floor(new Date(2026, 10, 18, 18, 54).getTime() / 1000);
    expect(formatAbsoluteTimestamp(seconds)).toMatch(/2026/);
    expect(formatAbsoluteTimestamp(0, { fallback: "Unknown" })).toBe("Unknown");
  });
});
