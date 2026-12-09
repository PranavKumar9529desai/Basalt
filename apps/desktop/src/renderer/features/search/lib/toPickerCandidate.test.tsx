import { render } from "@testing-library/react";
import { isValidElement, type ReactElement } from "react";
import { describe, expect, it } from "vitest";

import type { FileResult } from "../types";
import { toPickerCandidate } from "./toPickerCandidate";

function result(overrides: Partial<FileResult>): FileResult {
  return {
    path: "note.md",
    title: "note",
    score: 0,
    indices: [],
    ...overrides,
  };
}

function leadingProps(candidate: ReturnType<typeof toPickerCandidate>) {
  const leading = candidate.leading;
  expect(isValidElement(leading)).toBe(true);
  return (leading as ReactElement<{ path: string; leafKind?: string | null }>)
    .props;
}

describe("toPickerCandidate", () => {
  it("gives a markdown row a clean stem title, no badge, and a LeafIcon", () => {
    const candidate = toPickerCandidate(
      result({ path: "notes/daily.md", title: "daily" }),
    );
    expect(candidate.title).toBe("daily");
    expect(candidate.badge).toBeUndefined();
    expect(leadingProps(candidate).path).toBe("notes/daily.md");
    const { container } = render(<>{candidate.leading}</>);
    expect(container.querySelector("svg")).toBeInTheDocument();
  });

  it("badges a .base row BASE and keeps its leaf icon", () => {
    const candidate = toPickerCandidate(
      result({ path: "Projects.base", title: "Projects.base" }),
    );
    expect(candidate.title).toBe("Projects.base");
    expect(candidate.badge).toBe("BASE");
    expect(leadingProps(candidate).path).toBe("Projects.base");
  });

  it("keeps extension highlights on asset rows (title basis)", () => {
    // Query "pdf": suggester indices land in Suggestion.title "paper.pdf".
    const pdf = toPickerCandidate(
      result({
        path: "paper.pdf",
        title: "paper.pdf",
        indices: [6, 7, 8],
        indicesBasis: "title",
      }),
    );
    expect(pdf.title).toBe("paper.pdf");
    expect(pdf.highlights).toEqual([6, 7, 8]);

    // Query "base": indices land in "Projects.base".
    const base = toPickerCandidate(
      result({
        path: "Projects.base",
        title: "Projects.base",
        indices: [9, 10, 11, 12],
        indicesBasis: "title",
      }),
    );
    expect(base.title).toBe("Projects.base");
    expect(base.highlights).toEqual([9, 10, 11, 12]);
  });

  it("keeps folder-segment highlights in place on the path basis", () => {
    // Indices are byte offsets into the full path; "Maths" starts at 9.
    const candidate = toPickerCandidate(
      result({
        path: "Fleeting/Maths/chapter 6.md",
        title: "chapter 6",
        folder: "Fleeting/Maths",
        indices: [9, 10, 11, 12, 13],
        indicesBasis: "path",
      }),
    );
    expect(candidate.title).toBe("Fleeting/Maths/chapter 6.md");
    expect(candidate.highlights).toEqual([9, 10, 11, 12, 13]);
    expect(candidate.subtitle).toBeUndefined();
  });

  it("badges canvas, pdf, office, and plugin rows", () => {
    expect(toPickerCandidate(result({ path: "board.canvas" })).badge).toBe(
      "CANVAS",
    );
    expect(toPickerCandidate(result({ path: "paper.pdf" })).badge).toBe("PDF");
    expect(toPickerCandidate(result({ path: "spec.docx" })).badge).toBe("DOC");
    expect(toPickerCandidate(result({ path: "sketch.tldraw" })).badge).toBe(
      "TLDRAW",
    );
  });

  it("carries leafKind so a renamed marker-note keeps its leaf icon", () => {
    const candidate = toPickerCandidate(
      result({ path: "board.md", leafKind: "kanban" }),
    );
    expect(candidate.badge).toBeUndefined();
    expect(leadingProps(candidate)).toMatchObject({
      path: "board.md",
      leafKind: "kanban",
    });
  });

  it("renders a leading icon for every row kind", () => {
    for (const path of ["a.md", "a.base", "a.canvas", "a.pdf", "a.tldraw"]) {
      const candidate = toPickerCandidate(result({ path }));
      const { container, unmount } = render(<>{candidate.leading}</>);
      expect(container.querySelector("svg"), path).toBeInTheDocument();
      unmount();
    }
  });
});
