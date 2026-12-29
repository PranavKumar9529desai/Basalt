import { describe, expect, it } from "vitest";
import type { CanvasEdge, CanvasNode } from "../types";
import {
  CANVAS_CLIPBOARD_MIME,
  cloneClipboardPayload,
  layoutMultiFileNodes,
  parseExternalPasteText,
  serializeSelectionForClipboard,
} from "./canvasClipboard";
import { CanvasSceneStore } from "./sceneStore";

function makeNode(
  id: string,
  x: number,
  y: number,
  width = 100,
  height = 50,
): CanvasNode {
  return { id, type: "text", text: id, x, y, width, height };
}

function makeEdge(id: string, fromNode: string, toNode: string): CanvasEdge {
  return { id, fromNode, toNode };
}

function sequentialIds(prefix = "id"): () => string {
  let next = 0;
  return () => `${prefix}-${(next += 1)}`;
}

describe("CANVAS_CLIPBOARD_MIME", () => {
  it("uses Obsidian's canvas clipboard MIME", () => {
    expect(CANVAS_CLIPBOARD_MIME).toBe("obsidian/canvas");
  });
});

describe("serializeSelectionForClipboard", () => {
  it("returns null when nothing is selected", () => {
    const store = new CanvasSceneStore();
    store.load({ nodes: [makeNode("a", 0, 0)], edges: [] });
    expect(serializeSelectionForClipboard(store, new Set())).toBeNull();
  });

  it("collects selected nodes and only edges with both endpoints selected", () => {
    const store = new CanvasSceneStore();
    store.load({
      nodes: [
        makeNode("a", 0, 0, 100, 50),
        makeNode("b", 200, 100, 100, 50),
        makeNode("c", 400, 0, 100, 50),
      ],
      edges: [
        makeEdge("ab", "a", "b"),
        makeEdge("bc", "b", "c"),
        makeEdge("ca", "c", "a"),
        makeEdge("aa", "a", "a"),
      ],
    });
    const payload = serializeSelectionForClipboard(store, new Set(["a", "b"]));
    expect(payload).not.toBeNull();
    expect(payload!.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(payload!.edges.map((e) => e.id)).toEqual(["ab", "aa"]);
    expect(payload!.center).toEqual({ x: 150, y: 75 });
  });

  it("copies node and edge fields without sharing references", () => {
    const store = new CanvasSceneStore();
    store.load({
      nodes: [makeNode("a", 0, 0), makeNode("b", 200, 0)],
      edges: [makeEdge("e", "a", "b")],
    });
    const payload = serializeSelectionForClipboard(store, new Set(["a", "b"]))!;
    payload.nodes[0]!.x = 999;
    payload.edges[0]!.label = "changed";
    expect(store.getNode("a")!.x).toBe(0);
    expect(store.getEdge("e")!.label).toBeUndefined();
  });
});

describe("cloneClipboardPayload", () => {
  it("centers the copy at the target point with fresh ids and remapped edges", () => {
    const payload = {
      nodes: [makeNode("a", 0, 0, 100, 50), makeNode("b", 100, 50, 100, 50)],
      edges: [makeEdge("e", "a", "b")],
      center: { x: 100, y: 50 },
    };
    const result = cloneClipboardPayload(
      payload,
      { x: 500, y: 300 },
      sequentialIds("new"),
    );
    expect(result.nodes.map((n) => n.id)).toEqual(["new-1", "new-2"]);
    expect(result.nodes[0]).toMatchObject({ x: 400, y: 250, width: 100, height: 50 });
    expect(result.nodes[1]).toMatchObject({ x: 500, y: 300 });
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0]).toMatchObject({
      id: "new-3",
      fromNode: "new-1",
      toNode: "new-2",
    });
  });

  it("drops edges whose endpoints are not present in the payload", () => {
    const payload = {
      nodes: [makeNode("a", 10, 10)],
      edges: [makeEdge("e1", "a", "missing"), makeEdge("e2", "missing", "a")],
      center: { x: 0, y: 0 },
    };
    const result = cloneClipboardPayload(payload, { x: 0, y: 0 }, sequentialIds());
    expect(result.nodes).toHaveLength(1);
    expect(result.edges).toEqual([]);
  });

  it("generates 16-character hex ids by default", () => {
    const result = cloneClipboardPayload(
      {
        nodes: [makeNode("a", 0, 0)],
        edges: [],
        center: { x: 0, y: 0 },
      },
      { x: 0, y: 0 },
    );
    expect(result.nodes[0]!.id).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("layoutMultiFileNodes", () => {
  it("lays out files in a 10-column grid with 45px gaps", () => {
    const files = Array.from({ length: 12 }, (_, i) => ({ file: `file-${i}.md` }));
    const nodes = layoutMultiFileNodes(
      files,
      { x: 100, y: 200 },
      sequentialIds("node"),
    );
    expect(nodes).toHaveLength(12);
    expect(nodes[0]).toMatchObject({
      id: "node-1",
      type: "file",
      file: "file-0.md",
      x: 100,
      y: 200,
      width: 400,
      height: 400,
    });
    expect(nodes[9]).toMatchObject({ x: 100 + 9 * 445, y: 200 });
    expect(nodes[10]).toMatchObject({ x: 100, y: 200 + 445 });
    expect(nodes[11]).toMatchObject({ x: 545, y: 645 });
  });

  it("honors per-file dimensions for placement and row height", () => {
    const nodes = layoutMultiFileNodes(
      [
        { file: "wide.png", width: 640, height: 360 },
        { file: "tall.png", width: 200, height: 500 },
        { file: "note.md" },
      ],
      { x: 0, y: 0 },
      sequentialIds(),
    );
    expect(nodes[0]).toMatchObject({ x: 0, y: 0, width: 640, height: 360 });
    expect(nodes[1]).toMatchObject({ x: 685, y: 0, width: 200, height: 500 });
    expect(nodes[2]).toMatchObject({ x: 930, y: 0, width: 400, height: 400 });
  });

  it("returns an empty list for no files", () => {
    expect(layoutMultiFileNodes([], { x: 0, y: 0 })).toEqual([]);
  });
});

describe("parseExternalPasteText", () => {
  it("parses regular URLs as 400x400 centered link nodes", () => {
    const node = parseExternalPasteText(
      "  https://example.com/page  ",
      { x: 500, y: 300 },
      () => "link-1",
    );
    expect(node).toEqual({
      id: "link-1",
      type: "link",
      url: "https://example.com/page",
      x: 300,
      y: 100,
      width: 400,
      height: 400,
    });
  });

  it("uses 640x360 for video URLs", () => {
    const node = parseExternalPasteText(
      "https://www.youtube.com/watch?v=abc",
      { x: 500, y: 300 },
      () => "video-1",
    );
    expect(node).toMatchObject({
      type: "link",
      width: 640,
      height: 360,
      x: 180,
      y: 120,
    });
    const mp4 = parseExternalPasteText(
      "https://cdn.example.com/clip.mp4?token=1",
      { x: 0, y: 0 },
      () => "video-2",
    );
    expect(mp4).toMatchObject({ width: 640, height: 360 });
  });

  it("parses plain text as a centered 250x60 text node", () => {
    const node = parseExternalPasteText(
      "  hello world  ",
      { x: 200, y: 100 },
      () => "text-1",
    );
    expect(node).toEqual({
      id: "text-1",
      type: "text",
      text: "hello world",
      x: 75,
      y: 70,
      width: 250,
      height: 60,
    });
  });

  it("returns null for empty or whitespace-only text", () => {
    expect(parseExternalPasteText("", { x: 0, y: 0 })).toBeNull();
    expect(parseExternalPasteText("   \n\t ", { x: 0, y: 0 })).toBeNull();
  });
});
