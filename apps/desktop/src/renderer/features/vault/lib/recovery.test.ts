import { describe, expect, it } from "vitest";
import {
  errorMessage,
  isRecoveryTextLeaf,
  mergeRecoveryFiles,
  olderVersion,
  recoveryFileBadge,
} from "./recovery";

const versions = [
  { timestamp: "300" },
  { timestamp: "200" },
  { timestamp: "100" },
];

describe("errorMessage", () => {
  it("shows the host message without the RPC wrapper", () => {
    expect(
      errorMessage(
        new Error(
          "Error invoking remote method 'basalt:rpc': Error: Error: no workspace database installed",
        ),
      ),
    ).toBe("no workspace database installed");
  });

  it("keeps a message that carries no wrapper", () => {
    expect(errorMessage(new Error("version not found"))).toBe(
      "version not found",
    );
    expect(errorMessage("boom")).toBe("boom");
  });
});

describe("olderVersion", () => {
  it("returns the next entry in a newest-first timeline", () => {
    expect(olderVersion(versions as never, "300")).toEqual({ timestamp: "200" });
    expect(olderVersion(versions as never, "100")).toBeNull();
    expect(olderVersion(versions as never, null)).toBeNull();
  });
});

describe("isRecoveryTextLeaf", () => {
  it("accepts markdown, canvas, excalidraw, and base paths case-insensitively", () => {
    expect(isRecoveryTextLeaf("notes/a.md")).toBe(true);
    expect(isRecoveryTextLeaf("NOTES/A.MD")).toBe(true);
    expect(isRecoveryTextLeaf("boards/flow.canvas")).toBe(true);
    expect(isRecoveryTextLeaf("draw/sketch.excalidraw")).toBe(true);
    expect(isRecoveryTextLeaf("draw/diag.excalidraw.md")).toBe(true);
    expect(isRecoveryTextLeaf("views/tasks.base")).toBe(true);
    expect(isRecoveryTextLeaf("assets/pic.png")).toBe(false);
    expect(isRecoveryTextLeaf("docs/manual.pdf")).toBe(false);
  });
});

describe("recoveryFileBadge", () => {
  it("returns leaf badges only for non-markdown leaves", () => {
    expect(recoveryFileBadge("notes/a.md")).toBeNull();
    expect(recoveryFileBadge("boards/flow.canvas")).toBe("canvas");
    expect(recoveryFileBadge("draw/sketch.excalidraw")).toBe("excalidraw");
    expect(recoveryFileBadge("draw/diag.excalidraw.md")).toBe("excalidraw");
    expect(recoveryFileBadge("views/tasks.base")).toBe("base");
  });
});

describe("mergeRecoveryFiles", () => {
  it("merges deleted leaves and .base files without duplicating suggested notes", () => {
    const merged = mergeRecoveryFiles(
      ["notes/a.md", "boards/flow.canvas", "assets/skip.png"],
      [
        "boards/flow.canvas",
        "views/tasks.base",
        "deleted/old.md",
        "draw/sketch.excalidraw",
        "ignored.pdf",
      ],
      "",
    );
    expect(merged).toEqual([
      "notes/a.md",
      "boards/flow.canvas",
      "deleted/old.md",
      "draw/sketch.excalidraw",
      "views/tasks.base",
    ]);

    expect(
      mergeRecoveryFiles(
        ["notes/a.md"],
        ["views/tasks.base", "deleted/old.md"],
        "tasks",
      ),
    ).toEqual(["notes/a.md", "views/tasks.base"]);
  });
});
