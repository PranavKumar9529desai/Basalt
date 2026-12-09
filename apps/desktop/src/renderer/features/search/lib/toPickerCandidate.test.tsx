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
    const candidate = toPickerCandidate(result({ path: "notes/daily.md" }));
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
    expect(candidate.title).toBe("Projects");
    expect(candidate.badge).toBe("BASE");
    expect(leadingProps(candidate).path).toBe("Projects.base");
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
