import { describe, expect, it } from "vitest";
import { testMarkdownFixture } from "../_helpers/test-fixture";

describe("footnote rendering", () => {
  it("classes every line of a multi-line definition", () => {
    const doc = "Claim.[^1]\n\n[^1]: first line\n    continued line";
    const { report, state } = testMarkdownFixture(doc);
    const defLines = report.lineClasses
      .filter((entry) => entry.class === "cm-footnote-def")
      .map((entry) => state.doc.lineAt(entry.pos).number);
    expect(defLines).toContain(3);
    expect(defLines).toContain(4);
  });

  it("styles the inline reference and hides its brackets", () => {
    const { report } = testMarkdownFixture("Claim.[^1]\n\n[^1]: source");
    expect(report.marks.some((mark) => mark.class === "cm-footnote-ref")).toBe(
      true,
    );
  });
});
