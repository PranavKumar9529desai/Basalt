import { createIconSvg } from "@workspace/ui/components/icons";
import type { ViewRegistryLike } from "../lib/leafIcon";
import { describe, expect, it } from "vitest";

import type { FileResult } from "../types";
import {
  toPickerCandidate,
  toPickerCandidateForPath,
} from "./toPickerCandidate";

function result(overrides: Partial<FileResult>): FileResult {
  return {
    path: "note.md",
    title: "note",
    score: 0,
    indices: [],
    ...overrides,
  };
}

function leadingGlyph(candidate: ReturnType<typeof toPickerCandidate>) {
  const leading = candidate.leading;
  expect(leading).toBeTruthy();
  if (!leading) throw new Error("expected a leading icon name");
  return leading;
}

function renderLeading(candidate: ReturnType<typeof toPickerCandidate>) {
  const icon = createIconSvg(candidate.leading, { size: 16, stroke: 1.5 });
  return icon;
}

describe("toPickerCandidate", () => {
  it("gives a markdown row a clean stem title, no badge, and a LeafIcon", () => {
    const candidate = toPickerCandidate(
      result({ path: "notes/daily.md", title: "daily" }),
    );
    expect(candidate.title).toBe("daily");
    expect(candidate.badge).toBeUndefined();
    expect(leadingGlyph(candidate)).toBe("file-text");
    expect(renderLeading(candidate)).not.toBeNull();
  });

  it("shows the extension in a .base row's title (no badge repeating it)", () => {
    const candidate = toPickerCandidate(
      result({ path: "Projects.base", title: "Projects.base" }),
    );
    expect(candidate.title).toBe("Projects.base");
    expect(candidate.badge).toBeUndefined();
    expect(leadingGlyph(candidate)).toBeTruthy();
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

  it("keeps folder-segment highlights in place on the path basis and omits .md", () => {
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
    expect(candidate.title).toBe("Fleeting/Maths/chapter 6");
    expect(candidate.highlights).toEqual([9, 10, 11, 12, 13]);
    expect(candidate.subtitle).toBeUndefined();
  });

  it("keeps non-Markdown extensions on the path basis", () => {
    expect(
      toPickerCandidate(
        result({
          path: "Design/Projects.base",
          title: "Projects",
          indicesBasis: "path",
        }),
      ).title,
    ).toBe("Design/Projects.base");
    expect(
      toPickerCandidate(
        result({
          path: "boards/roadmap.canvas",
          title: "roadmap",
          indicesBasis: "path",
        }),
      ).title,
    ).toBe("boards/roadmap.canvas");
  });

  it("keeps a non-Markdown extension in the title-basis display", () => {
    expect(
      toPickerCandidate(
        result({ path: "boards/roadmap.canvas", title: "roadmap" }),
      ),
    ).toMatchObject({
      title: "roadmap.canvas",
      subtitle: "boards",
    });
  });

  it("adds no badge to canvas, pdf, office, or plugin rows", () => {
    for (const path of [
      "board.canvas",
      "paper.pdf",
      "spec.docx",
      "sketch.tldraw",
    ]) {
      expect(toPickerCandidate(result({ path })).badge, path).toBeUndefined();
    }
  });

  it("carries leafKind so a renamed marker-note keeps its leaf icon", () => {
    const views = {
      viewTypeForPath: () => null,
      get: (type: string) =>
        type === "kanban" ? { type, glyph: "kanban" } : undefined,
    } as unknown as ViewRegistryLike;
    const candidate = toPickerCandidate(
      result({ path: "board.md", leafKind: "kanban" }),
      views,
    );
    expect(candidate.badge).toBeUndefined();
    expect(leadingGlyph(candidate)).toBe("kanban");
  });

  it("renders a leading icon for every row kind", () => {
    for (const path of ["a.md", "a.base", "a.canvas", "a.pdf", "a.tldraw"]) {
      const candidate = toPickerCandidate(result({ path }));
      expect(renderLeading(candidate), path).not.toBeNull();
    }
  });
});

describe("toPickerCandidateForPath", () => {
  it("gives a nested Markdown recent a stem title, folder subtitle, and icon", () => {
    const candidate = toPickerCandidateForPath("notes/daily.md");
    expect(candidate.id).toBe("notes/daily.md");
    expect(candidate.title).toBe("daily");
    expect(candidate.subtitle).toBe("notes");
    expect(renderLeading(candidate)).not.toBeNull();
  });

  it("gives a root Markdown recent no folder subtitle", () => {
    expect(toPickerCandidateForPath("daily.md").subtitle).toBe("");
  });

  it("keeps the extension in a non-Markdown recent's title", () => {
    expect(toPickerCandidateForPath("Projects.base").title).toBe(
      "Projects.base",
    );
    expect(toPickerCandidateForPath("paper.pdf").title).toBe("paper.pdf");
    expect(toPickerCandidateForPath("spec.docx").title).toBe("spec.docx");
    expect(toPickerCandidateForPath("boards/roadmap.canvas").title).toBe(
      "roadmap.canvas",
    );
  });

  it("keeps .markdown explicit in Markdown recent titles", () => {
    expect(toPickerCandidateForPath("notes/daily.markdown")).toMatchObject({
      title: "daily.markdown",
      subtitle: "notes",
    });
  });

  it("keeps compound suffixes in drawing recent titles", () => {
    expect(
      toPickerCandidateForPath("Excalidraw/Untitled.excalidraw.md"),
    ).toMatchObject({
      title: "Untitled.excalidraw",
      subtitle: "Excalidraw",
    });
    expect(
      toPickerCandidate(
        result({
          path: "Excalidraw/Untitled.excalidraw.md",
          title: "Untitled.excalidraw",
          indicesBasis: "path",
        }),
      ).title,
    ).toBe("Excalidraw/Untitled.excalidraw");
  });

  it("renders a leading icon for every recent kind", () => {
    for (const path of ["a.md", "a.base", "a.pdf", "a.docx"]) {
      const candidate = toPickerCandidateForPath(path);
      expect(
        renderLeading(candidate as ReturnType<typeof toPickerCandidate>),
        path,
      ).not.toBeNull();
    }
  });
});
