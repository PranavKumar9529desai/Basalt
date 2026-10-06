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
    // `.excalidraw` / `.canvas` are unambiguous: extension decides.
    expect(await resolveLeafType("sketch.excalidraw")).toBe("drawing");
    expect(await resolveLeafType("whiteboard.canvas")).toBe("canvas");
    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  it("routes drawing-suffixed md paths to drawing without any IPC", async () => {
    expect(await resolveLeafType("diagram.excalidraw.md")).toBe("drawing");
    expect(await resolveLeafType("flowchart.drawing.md")).toBe("drawing");
    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  it("routes kanban-suffixed paths to kanban without any IPC", async () => {
    expect(await resolveLeafType("board.kanban.md")).toBe("kanban");
    expect(await resolveLeafType("board.kanban")).toBe("kanban");
    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  it("routes calendar-suffixed paths to calendar without any IPC", async () => {
    expect(await resolveLeafType("events.calendar.md")).toBe("calendar");
    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  it("resolves standard md notes to markdown immediately without any IPC", async () => {
    expect(await resolveLeafType("notes.md")).toBe("markdown");
    expect(await resolveLeafType("A Architecto Excepteur Voluptas.md")).toBe(
      "markdown",
    );
    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  it("consumes the indexed leaf-kind payload without any IPC", async () => {
    expect(await resolveLeafType("carfleet.md", "drawing")).toBe("drawing");
    expect(await resolveLeafType("board.md", "kanban")).toBe("kanban");
    expect(await resolveLeafType("events.md", "calendar")).toBe("calendar");
    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  it("queries the backend for non-standard/unrecognized extensions when leafKind is absent", async () => {
    mockedInvoke.mockResolvedValue("custom");
    expect(await resolveLeafType("data_blob")).toBe("custom");
    expect(mockedInvoke).toHaveBeenCalledWith("resolve_note_kind", {
      path: "data_blob",
    });
  });

  it("falls back to markdown when backend classification errors", async () => {
    mockedInvoke.mockRejectedValue(new Error("io"));
    expect(await resolveLeafType("unknown_file")).toBe("markdown");
  });
});
