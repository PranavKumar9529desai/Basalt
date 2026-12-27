import { describe, expect, it } from "vitest";
import {
  basename,
  basenameWithoutMd,
  dirname,
  extensionOf,
  folderPathFromUri,
  folderUriFor,
  isFolderUri,
  label,
  migrateLegacyVaultPath,
  isBasePath,
  isCalendarPath,
  isCanvasPath,
  isDrawingPath,
  isKanbanPath,
  isMarkdownPath,
  isNotePath,
  isSameOrDescendantPath,
  movedPath,
  normalizePath,
  pathWithoutMd,
  segmentsOf,
  stemOf,
} from "./paths";
import vectors from "./display-label-vectors.json";

describe("paths utility", () => {
  describe("basename", () => {
    it("extracts filename from POSIX path", () => {
      expect(basename("folder/subfolder/note.md")).toBe("note.md");
    });

    it("extracts filename from Windows path", () => {
      expect(basename("folder\\subfolder\\note.md")).toBe("note.md");
    });

    it("returns bare filename unchanged", () => {
      expect(basename("note.md")).toBe("note.md");
    });

    it("handles empty path", () => {
      expect(basename("")).toBe("");
    });
  });

  describe("dirname", () => {
    it("extracts directory from POSIX path", () => {
      expect(dirname("folder/subfolder/note.md")).toBe("folder/subfolder");
    });

    it("extracts directory from Windows path", () => {
      expect(dirname("folder\\subfolder\\note.md")).toBe("folder/subfolder");
    });

    it("returns empty string for root-level files", () => {
      expect(dirname("note.md")).toBe("");
      expect(dirname("/note.md")).toBe("");
    });

    it("handles empty path", () => {
      expect(dirname("")).toBe("");
    });
  });

  describe("display label vectors", () => {
    it("basenameWithoutMd matches the shared Rust vectors", () => {
      for (const [input, expected] of vectors.basename_without_md) {
        expect(basenameWithoutMd(input), input).toBe(expected);
      }
    });

    it("pathWithoutMd matches the shared Rust vectors", () => {
      for (const [input, expected] of vectors.path_without_md) {
        expect(pathWithoutMd(input), input).toBe(expected);
      }
    });
  });

  describe("stemOf", () => {
    it("strips .md extension", () => {
      expect(stemOf("folder/subfolder/meeting.md")).toBe("meeting");
    });

    it("strips .canvas extension", () => {
      expect(stemOf("project/diagram.canvas")).toBe("diagram");
    });

    it("handles filenames with no extension", () => {
      expect(stemOf("notes/untitled")).toBe("untitled");
    });

    it("strips compound extensions correctly", () => {
      expect(stemOf("sketch.excalidraw.md")).toBe("sketch");
      expect(stemOf("diagrams/architecture.EXCALIDRAW.MD")).toBe(
        "architecture",
      );
      expect(stemOf("flowchart.drawing.md")).toBe("flowchart");
      expect(stemOf("FLOWCHART.DRAWING.MD")).toBe("FLOWCHART");
      expect(stemOf("sprint.kanban.md")).toBe("sprint");
      expect(stemOf("SPRINT.KANBAN.MD")).toBe("SPRINT");
      expect(stemOf("events.calendar.md")).toBe("events");
      expect(stemOf("EVENTS.CALENDAR.MD")).toBe("EVENTS");
      expect(stemOf("whiteboard.excalidraw")).toBe("whiteboard");
      expect(stemOf("board.kanban")).toBe("board");
    });

    it("handles multiple dots correctly", () => {
      expect(stemOf("archive.tar.gz")).toBe("archive.tar");
    });
  });

  describe("extension checkers", () => {
    it("identifies markdown files case-insensitively", () => {
      expect(isMarkdownPath("note.md")).toBe(true);
      expect(isMarkdownPath("note.MD")).toBe(true);
      // .markdown is registered for the markdown leaf in LEAF_EXTENSIONS
      // (same source as app-shell/registrations.ts), so the predicate agrees.
      expect(isMarkdownPath("note.markdown")).toBe(true);
      expect(isMarkdownPath("note.canvas")).toBe(false);
      expect(isMarkdownPath("")).toBe(false);
    });

    it("identifies canvas files case-insensitively", () => {
      expect(isCanvasPath("board.canvas")).toBe(true);
      expect(isCanvasPath("board.CANVAS")).toBe(true);
      expect(isCanvasPath("board.md")).toBe(false);
      expect(isCanvasPath("")).toBe(false);
    });

    it("identifies drawing files case-insensitively", () => {
      expect(isDrawingPath("diagram.excalidraw.md")).toBe(true);
      expect(isDrawingPath("sketch.EXCALIDRAW.MD")).toBe(true);
      expect(isDrawingPath("diagram.drawing.md")).toBe(true);
      expect(isDrawingPath("sketch.DRAWING.MD")).toBe(true);
      expect(isDrawingPath("scene.excalidraw")).toBe(true);
      expect(isDrawingPath("scene.EXCALIDRAW")).toBe(true);
      expect(isDrawingPath("note.md")).toBe(false);
      expect(isDrawingPath("board.canvas")).toBe(false);
      expect(isDrawingPath("")).toBe(false);
    });

    it("identifies kanban files case-insensitively", () => {
      expect(isKanbanPath("board.kanban.md")).toBe(true);
      expect(isKanbanPath("board.KANBAN.MD")).toBe(true);
      expect(isKanbanPath("board.kanban")).toBe(true);
      expect(isKanbanPath("board.KANBAN")).toBe(true);
      expect(isKanbanPath("note.md")).toBe(false);
      expect(isKanbanPath("")).toBe(false);
    });

    it("identifies calendar files case-insensitively", () => {
      expect(isCalendarPath("events.calendar.md")).toBe(true);
      expect(isCalendarPath("events.CALENDAR.MD")).toBe(true);
      expect(isCalendarPath("events.md")).toBe(false);
      expect(isCalendarPath("")).toBe(false);
    });

    it("identifies base files case-insensitively", () => {
      expect(isBasePath("Projects.base")).toBe(true);
      expect(isBasePath("Projects.BASE")).toBe(true);
      expect(isBasePath("base.md")).toBe(false);
      expect(isBasePath("")).toBe(false);
    });

    it("keeps bases out of the note surface", () => {
      expect(isNotePath("Projects.base")).toBe(false);
    });

    it("mirrors the generated in-graph suffixes", () => {
      for (const p of [
        "note.md",
        "note.markdown",
        "board.canvas",
        "sketch.excalidraw",
        "sketch.excalidraw.md",
        "board.kanban",
        "board.kanban.md",
        "events.calendar.md",
      ]) {
        expect(isNotePath(p), p).toBe(true);
      }
      for (const p of [
        "Projects.base",
        "paper.pdf",
        "spec.docx",
        "photo.png",
        "notes.txt",
        "",
      ]) {
        expect(isNotePath(p), p).toBe(false);
      }
    });
  });

  describe("normalizePath", () => {
    it("normalizes slashes and collapses duplicates", () => {
      expect(normalizePath("folder\\subfolder//file.md")).toBe(
        "folder/subfolder/file.md",
      );
    });

    it("trims leading and trailing slashes", () => {
      expect(normalizePath("/folder/file.md/")).toBe("folder/file.md");
    });

    it("handles empty string", () => {
      expect(normalizePath("")).toBe("");
    });
  });
});

describe("extensionOf", () => {
  it("returns the lowercase suffix", () => {
    expect(extensionOf("docs/notes/meeting.md")).toBe("md");
    expect(extensionOf("image.PNG")).toBe("png");
  });

  it("returns last suffix only for dotted names", () => {
    expect(extensionOf("archive.tar.gz")).toBe("gz");
  });

  it("returns empty when no extension", () => {
    expect(extensionOf("untitled")).toBe("");
    expect(extensionOf("folder/")).toBe("");
    expect(extensionOf("")).toBe("");
  });
});

describe("segmentsOf", () => {
  it("splits normalized segments", () => {
    expect(segmentsOf("/docs//notes/meeting.md/")).toEqual([
      "docs",
      "notes",
      "meeting.md",
    ]);
  });

  it("handles windows separators", () => {
    expect(segmentsOf("folder\\sub\\file.md")).toEqual([
      "folder",
      "sub",
      "file.md",
    ]);
  });

  it("returns [] for empty or root-only paths", () => {
    expect(segmentsOf("")).toEqual([]);
    expect(segmentsOf("/")).toEqual([]);
  });
});

describe("migrateLegacyVaultPath", () => {
  it("converts only paths inside the active vault", () => {
    expect(migrateLegacyVaultPath("/vault", "/vault/notes/meeting.md")).toBe(
      "notes/meeting.md",
    );
    expect(migrateLegacyVaultPath("/vault", "/other/notes/meeting.md")).toBe(
      null,
    );
  });

  it("normalizes existing relative and mixed-separator Windows paths", () => {
    expect(migrateLegacyVaultPath("/vault", "notes\\meeting.md")).toBe(
      "notes/meeting.md",
    );
    expect(
      migrateLegacyVaultPath(
        "C:\\Users\\user\\vault",
        "c:/users/user/vault/notes/meeting.md",
      ),
    ).toBe("notes/meeting.md");
  });

  it("preserves view IDs and rejects paths escaping the active vault", () => {
    expect(migrateLegacyVaultPath("/vault", "view://graph")).toBe(
      "view://graph",
    );
    expect(migrateLegacyVaultPath("/vault", "folder://projects/sub")).toBe(
      "folder://projects/sub",
    );
    expect(migrateLegacyVaultPath("/vault", "/vault/../outside.md")).toBe(null);
  });

  it("formats and parses folder:// URIs and preserves dotted folder names in label()", () => {
    expect(isFolderUri("folder://projects/v1.0")).toBe(true);
    expect(isFolderUri("projects/v1.0")).toBe(false);
    expect(folderPathFromUri("folder://projects/sub/")).toBe("projects/sub");
    expect(folderUriFor("/projects/sub/")).toBe("folder://projects/sub");
    expect(label("folder://projects/v1.0")).toBe("v1.0");
    expect(label("folder://")).toBe("Vault");
  });
});

describe("move and containment helpers", () => {
  it("resolves exact moves, descendant moves, and folder:// URIs", () => {
    expect(movedPath("a.md", [{ from: "a.md", to: "b.md" }])).toBe("b.md");
    expect(movedPath("docs/a.md", [{ from: "docs", to: "notes" }])).toBe(
      "notes/a.md",
    );
    expect(
      movedPath("folder://docs/sub", [{ from: "docs", to: "notes" }]),
    ).toBe("folder://notes/sub");
    expect(
      movedPath("other.md", [{ from: "docs", to: "notes" }]),
    ).toBeUndefined();
  });

  it("matches only the root itself or its descendants", () => {
    expect(isSameOrDescendantPath("docs", "docs")).toBe(true);
    expect(isSameOrDescendantPath("docs/a.md", "docs")).toBe(true);
    expect(isSameOrDescendantPath("docs-extra", "docs")).toBe(false);
    expect(isSameOrDescendantPath("a.md", "")).toBe(false);
  });
});
