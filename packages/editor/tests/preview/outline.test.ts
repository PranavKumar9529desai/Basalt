import { describe, expect, it, vi } from "vitest";
import { collectNoteOutline, headingText } from "../../src/preview/outline";

describe("collectNoteOutline", () => {
  it("maps the canonical scan onto the completion shape", () => {
    const scan = vi.fn(() => ({
      headings: [
        { text: "Alpha", level: 1, line: 1 },
        { text: "Beta", level: 2, line: 4 },
      ],
      blocks: ["block-1"],
    }));
    expect(collectNoteOutline("# Alpha\n\n## Beta", scan)).toEqual({
      headings: ["Alpha", "Beta"],
      blocks: ["block-1"],
    });
    expect(scan).toHaveBeenCalledWith("# Alpha\n\n## Beta");
  });

  it("keeps the shared line-level heading helper", () => {
    expect(headingText("## Beta ##")).toBe("Beta");
    expect(headingText("plain", true)).toBe("plain");
    expect(headingText("plain")).toBeNull();
  });
});
