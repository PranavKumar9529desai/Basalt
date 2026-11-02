import { describe, expect, it, vi } from "vitest";
import {
  externalFromDragEvent,
  routeExternalContent,
  type ExternalContent,
} from "./clipboard";
import type { CanvasScene } from "./scene";

function fakeScene() {
  const addNodes = vi.fn();
  // Minimal fixture — only the router-touched slice of ReactFlowInstance.
  const scene = {
    addNodes,
    reactFlowInstance: {
      screenToFlowPosition: () => ({ x: 0, y: 0 }),
    },
  } as unknown as Pick<CanvasScene, "addNodes" | "reactFlowInstance">;
  return { scene, addNodes };
}

type ScenesNodes = Parameters<CanvasScene["addNodes"]>[0];

describe("canvas intake router", () => {
  it("routes plain text to a text card, centered on the intake point", async () => {
    const { scene, addNodes } = fakeScene();
    const items: ExternalContent[] = [{ kind: "text", text: "hello" }];
    await routeExternalContent(items, {
      scene,
      tab: { path: "x.canvas" },
      at: { x: 10, y: 20 },
    });

    expect(addNodes).toHaveBeenCalledTimes(1);
    const nodes = addNodes.mock.calls[0][0] as ScenesNodes;
    expect(nodes).toHaveLength(1);
    expect(nodes[0].type).toBe("canvasText");
    // createFromPayload centers the 250×140 card on the intake point.
    expect(nodes[0].position).toEqual({ x: 10 - 125, y: 20 - 70 });
    expect(nodes[0].data.text).toBe("hello");
  });

  it("routes URLs to a link card (claim priority: link beats text)", async () => {
    const { scene, addNodes } = fakeScene();
    await routeExternalContent(
      [{ kind: "text", text: "https://example.com/path" }],
      { scene, tab: { path: "x.canvas" }, at: { x: 0, y: 0 } },
    );

    const nodes = addNodes.mock.calls[0][0] as ScenesNodes;
    expect(nodes).toHaveLength(1);
    expect(nodes[0].type).toBe("canvasLink");
    expect(nodes[0].data.url).toBe("https://example.com/path");
  });

  it("routes pasted file paths to a file card", async () => {
    const { scene, addNodes } = fakeScene();
    await routeExternalContent([{ kind: "path", path: "Notes/My note.md" }], {
      scene,
      tab: { path: "x.canvas" },
      at: { x: 0, y: 0 },
    });

    const nodes = addNodes.mock.calls[0][0] as ScenesNodes;
    expect(nodes).toHaveLength(1);
    expect(nodes[0].type).toBe("canvasFile");
    expect(nodes[0].data.file).toBe("Notes/My note.md");
  });

  it("is a no-op for unclaimed content (no addNodes call)", async () => {
    const { scene, addNodes } = fakeScene();
    const unclaimed = { kind: "binary" } as unknown as ExternalContent;
    await routeExternalContent([unclaimed], {
      scene,
      tab: { path: "x.canvas" },
      at: { x: 0, y: 0 },
    });
    expect(addNodes).not.toHaveBeenCalled();
  });

  it("extracts file drops from DragEvent into path items", () => {
    const files = [
      { path: "/a.md", name: "a.md" },
      { path: "/b.png", name: "b.png" },
    ] as unknown as FileList;
    const items = externalFromDragEvent({
      dataTransfer: { files } as DataTransfer,
    });
    expect(items).toEqual([
      { kind: "path", path: "/a.md" },
      { kind: "path", path: "/b.png" },
    ]);
  });
});
