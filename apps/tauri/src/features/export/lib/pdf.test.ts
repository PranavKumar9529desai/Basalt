import { describe, expect, it } from "vitest";

import { buildPrintStyles, sanitizeFileName } from "./pdf";
import { DEFAULT_EXPORT_OPTIONS } from "../types";

const options = (over: Partial<typeof DEFAULT_EXPORT_OPTIONS> = {}) => ({
  ...DEFAULT_EXPORT_OPTIONS,
  ...over,
});

describe("sanitizeFileName", () => {
  it("strips characters illegal in filenames", () => {
    expect(sanitizeFileName('a/b\\c:d*e?f"g<h>i|j')).toBe("abcdefghij");
  });

  it("trims and never returns a blank name", () => {
    expect(sanitizeFileName("   spaced   ")).toBe("spaced");
    expect(sanitizeFileName("   ")).toBe("Untitled");
    expect(sanitizeFileName("///")).toBe("Untitled");
  });
});

describe("buildPrintStyles", () => {
  it("uses portrait dimensions by default", () => {
    const css = buildPrintStyles(options());
    // A4 portrait: 210mm wide, 297mm tall.
    expect(css).toContain("size: 210mm 297mm;");
  });

  it("swaps the page box in landscape", () => {
    const css = buildPrintStyles(options({ orientation: "landscape" }));
    expect(css).toContain("size: 297mm 210mm;");
  });

  it("honours every page size", () => {
    expect(buildPrintStyles(options({ pageSize: "Letter" }))).toContain(
      "size: 8.5in 11in;",
    );
    expect(buildPrintStyles(options({ pageSize: "Legal" }))).toContain(
      "size: 8.5in 14in;",
    );
  });

  it("falls back to A4 for an unknown page size", () => {
    // Defensive: the select is typed, but the CSS must stay valid.
    const css = buildPrintStyles(
      options({ pageSize: "Huge" as unknown as "A4" }),
    );
    expect(css).toContain("size: 210mm 297mm;");
  });

  it("only injects the theme reset when the theme is excluded", () => {
    const withTheme = buildPrintStyles(options({ includeTheme: true }));
    const withoutTheme = buildPrintStyles(options({ includeTheme: false }));
    // The reset force-blacks everything; it must only appear when the
    // user asked to drop the theme.
    expect(withTheme).not.toContain("color: #000 !important");
    expect(withoutTheme).toContain("color: #000 !important");
    expect(withoutTheme.length).toBeGreaterThan(withTheme.length);
  });

  it("always scopes the printed output to the preview container", () => {
    const css = buildPrintStyles(options());
    expect(css).toContain("#export-preview-container");
    expect(css).toContain("visibility: hidden");
    expect(css).toContain("visibility: visible !important");
  });
});
