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
      headingPaths: ["Alpha", "Alpha#Beta"],
      blocks: ["block-1"],
    });
    expect(scan).toHaveBeenCalledWith("# Alpha\n\n## Beta");
  });

  it("builds nested heading paths only across strictly increasing levels", () => {
    const scan = () => ({
      headings: [
        { text: "One", level: 1, line: 1 },
        { text: "Two", level: 2, line: 3 },
        { text: "Three", level: 3, line: 5 },
        { text: "Sibling", level: 2, line: 7 },
        { text: "Top", level: 1, line: 9 },
      ],
      blocks: [],
    });
    expect(collectNoteOutline("", scan).headingPaths).toEqual([
      "One",
      "One#Two",
      "One#Two#Three",
      "One#Sibling",
      "Top",
    ]);
  });

  it("keeps the shared line-level heading helper", () => {
    expect(headingText("## Beta ##")).toBe("Beta");
    expect(headingText("plain", true)).toBe("plain");
    expect(headingText("plain")).toBeNull();
  });
});
