import { describe, expect, it, vi, beforeEach, beforeAll } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

import { leafRegistry } from "@workspace/views";
import { resolveLeafType } from "./resolveLeafType";
import { invoke } from "@tauri-apps/api/core";

const mockedInvoke = vi.mocked(invoke);

describe("resolveLeafType", () => {
  beforeAll(() => {
    // The app-shell registrations never run under vitest; populate the
    // singleton with the real leaf types so leafTypeForPath works.
    leafRegistry.register({
      type: "markdown",
      name: "Markdown",
      extensions: [".md", ".markdown"],
      component: () => null,
    });
    leafRegistry.register({
      type: "drawing",
      name: "Drawing",
      extensions: [".drawing.md", ".excalidraw.md", ".excalidraw"],
      component: () => null,
    });
    leafRegistry.register({
      type: "kanban",
      name: "Kanban",
      extensions: [],
      component: () => null,
    });
    leafRegistry.register({
      type: "canvas",
      name: "Canvas",
      extensions: [".canvas"],
      component: () => null,
    });
    leafRegistry.register({
      type: "calendar",
      name: "Calendar",
      extensions: [],
      component: () => null,
    });
  });

  beforeEach(() => {
    mockedInvoke.mockReset();
  });
  it("uses the extension fast path without any IPC — non-markdown paths only", async () => {
    mockedInvoke.mockResolvedValue("markdown");
    // `.excalidraw` / `.canvas` are unambiguous: extension decides.
    expect(await resolveLeafType("sketch.excalidraw")).toBe("drawing");
    expect(await resolveLeafType("whiteboard.canvas")).toBe("canvas");
    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  it("never short-circuits on an md-suffixed path, even a drawing-looking one", async () => {
    // `.excalidraw.md` is plain markdown storage (ADR-052): the back-end
    // decides from content — a stale `.md` rename must not be a drawing.
    mockedInvoke.mockResolvedValue("markdown");
    expect(await resolveLeafType("diagram.excalidraw.md")).toBe("markdown");
    expect(mockedInvoke).toHaveBeenCalledWith("resolve_note_kind", {
      path: "diagram.excalidraw.md",
    });
  });

  it("consumes the indexed leaf-kind payload without any IPC", async () => {
    mockedInvoke.mockResolvedValue("drawing");
    expect(await resolveLeafType("carfleet.md", "drawing")).toBe("drawing");
    expect(await resolveLeafType("board.md", "kanban")).toBe("kanban");
    expect(await resolveLeafType("events.md", "calendar")).toBe("calendar");
    expect(mockedInvoke).not.toHaveBeenCalled();
  });
  it("routes a renamed drawing (.md carrying the marker) to the drawing leaf", async () => {
    mockedInvoke.mockResolvedValue("drawing");
    expect(await resolveLeafType("carfleet.md")).toBe("drawing");
    expect(mockedInvoke).toHaveBeenCalledWith("resolve_note_kind", {
      path: "carfleet.md",
    });
  });
  it("routes a renamed kanban board (.md carrying the kanban marker) to the kanban leaf", async () => {
    mockedInvoke.mockResolvedValue("kanban");
    expect(await resolveLeafType("board.md")).toBe("kanban");
    expect(mockedInvoke).toHaveBeenCalledWith("resolve_note_kind", {
      path: "board.md",
    });
  });

  it("routes a marker calendar note (.md carrying the calendar marker) to the calendar leaf", async () => {
    mockedInvoke.mockResolvedValue("calendar");
    expect(await resolveLeafType("events.md")).toBe("calendar");
    expect(mockedInvoke).toHaveBeenCalledWith("resolve_note_kind", {
      path: "events.md",
    });
  });
  it("keeps plain markdown as markdown", async () => {
    mockedInvoke.mockResolvedValue("markdown");
    expect(await resolveLeafType("notes.md")).toBe("markdown");
  });

  it("falls back to markdown when classification errors", async () => {
    mockedInvoke.mockRejectedValue(new Error("io"));
    expect(await resolveLeafType("gone.md")).toBe("markdown");
  });

  it("ignores a null payload and asks the backend", async () => {
    mockedInvoke.mockResolvedValue("drawing");
    expect(await resolveLeafType("carfleet.md", null)).toBe("drawing");
    expect(mockedInvoke).toHaveBeenCalledWith("resolve_note_kind", {
      path: "carfleet.md",
    });
  });
});
