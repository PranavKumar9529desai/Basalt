import { describe, expect, it } from "vitest";
import { normalizePreviewSvg } from "./preview-svg";

describe("normalizePreviewSvg", () => {
  it("parses viewBox, strips root width/height, and sets preserveAspectRatio", () => {
    const input =
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400" viewBox="0 0 800 400"><rect width="100" height="50" stroke-width="2" /></svg>';
    const result = normalizePreviewSvg(input);

    expect(result.intrinsicSize).toEqual({ width: 800, height: 400 });
    expect(result.svgHtml).not.toMatch(/<svg[^>]*\swidth=/);
    expect(result.svgHtml).not.toMatch(/<svg[^>]*\sheight=/);
    expect(result.svgHtml).toContain('preserveAspectRatio="xMidYMid meet"');
    // Inner element attributes remain intact
    expect(result.svgHtml).toContain('<rect width="100" height="50" stroke-width="2" />');
  });

  it("uses xMidYMin meet when align is top", () => {
    const input = '<svg viewBox="-10, -20, 320.5, 160.25"><g /></svg>';
    const result = normalizePreviewSvg(input, "top");

    expect(result.intrinsicSize).toEqual({ width: 320.5, height: 160.25 });
    expect(result.svgHtml).toContain('preserveAspectRatio="xMidYMin meet"');
  });

  it("replaces an existing preserveAspectRatio attribute", () => {
    const input =
      '<svg viewBox="0 0 200 100" preserveAspectRatio="none"><g /></svg>';
    const result = normalizePreviewSvg(input, "center");

    expect(result.svgHtml).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(result.svgHtml).not.toContain('preserveAspectRatio="none"');
  });

  it("synthesizes viewBox from numeric width/height when viewBox is absent", () => {
    const input = '<svg width="400px" height="250px"><circle r="10" /></svg>';
    const result = normalizePreviewSvg(input);

    expect(result.intrinsicSize).toEqual({ width: 400, height: 250 });
    expect(result.svgHtml).toContain('viewBox="0 0 400 250"');
    expect(result.svgHtml).not.toMatch(/<svg[^>]*\swidth=/);
    expect(result.svgHtml).not.toMatch(/<svg[^>]*\sheight=/);
  });

  it("preserves hyphenated attributes like stroke-width on the root svg", () => {
    const input =
      '<svg stroke-width="3" width="100" height="100" viewBox="0 0 100 100"></svg>';
    const result = normalizePreviewSvg(input);

    expect(result.svgHtml).toContain('stroke-width="3"');
    expect(result.svgHtml).not.toMatch(/\swidth="100"/);
  });

  it("returns non-svg input unchanged with null intrinsicSize", () => {
    const result = normalizePreviewSvg("<div>not svg</div>");
    expect(result).toEqual({ svgHtml: "<div>not svg</div>", intrinsicSize: null });
  });

  it("handles self-closing <svg ... /> tags cleanly", () => {
    const result = normalizePreviewSvg("<svg width=100 height=50/>");
    expect(result.intrinsicSize).toEqual({ width: 100, height: 50 });
    expect(result.svgHtml).toBe(
      '<svg viewBox="0 0 100 50" preserveAspectRatio="xMidYMid meet" />',
    );
  });

  it("replaces a degenerate viewBox=\"0 0 0 0\" using width and height", () => {
    const result = normalizePreviewSvg(
      '<svg viewBox="0 0 0 0" width="200" height="120"><rect /></svg>',
    );
    expect(result.intrinsicSize).toEqual({ width: 200, height: 120 });
    expect(result.svgHtml).toContain('viewBox="0 0 200 120"');
    expect(result.svgHtml).not.toContain('viewBox="0 0 0 0"');
  });
});
