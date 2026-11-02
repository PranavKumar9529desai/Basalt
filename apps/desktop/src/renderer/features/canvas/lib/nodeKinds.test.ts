import { describe, expect, it } from "vitest";
import {
  assembleNodeTypes,
  kindByDocumentType,
  kindByNodeType,
  kindForContent,
  registerCanvasNodeKind,
  type CanvasNodeKind,
} from "./nodeKinds";

describe("canvas node-kind registry", () => {
  it("resolves built-in kinds by document type and node type", () => {
    expect(kindByDocumentType("text")?.nodeType).toBe("canvasText");
    expect(kindByDocumentType("file")?.nodeType).toBe("canvasFile");
    expect(kindByDocumentType("link")?.nodeType).toBe("canvasLink");
    expect(kindByDocumentType("group")?.nodeType).toBe("canvasGroup");
    expect(kindByNodeType("canvasText")?.documentType).toBe("text");
    expect(kindByNodeType("canvasFile")?.documentType).toBe("file");
    expect(kindByNodeType("canvasLink")?.documentType).toBe("link");
    expect(kindByNodeType("canvasGroup")?.documentType).toBe("group");
  });

  it("returns undefined for unknown kinds", () => {
    expect(kindByDocumentType("obsidian-group")).toBeUndefined();
    expect(kindByNodeType("canvasWidget")).toBeUndefined();
  });

  it("rejects duplicate registrations", () => {
    const dup = {
      documentType: "text",
      nodeType: "canvasText",
      component: undefined,
      toXYFlow: undefined,
      toDocument: undefined,
      create: undefined,
    } as unknown as CanvasNodeKind;
    expect(() => registerCanvasNodeKind(dup)).toThrow(TypeError);
  });

  it("assembles the ReactFlow nodeTypes map including ghost + unknown", () => {
    const map = assembleNodeTypes();
    expect(Object.keys(map).sort()).toEqual([
      "canvasFile",
      "canvasGhost",
      "canvasGroup",
      "canvasLink",
      "canvasText",
      "canvasUnknown",
    ]);
  });

  it("creates nodes with per-kind geometry defaults", () => {
    const text = kindByDocumentType("text")!.create({ x: 1, y: 2 });
    expect(text.type).toBe("canvasText");
    expect(text.style).toMatchObject({ width: 250, height: 140 });
    expect(text.width).toBe(250);
    expect(text.height).toBe(140);
    expect(text.initialWidth).toBe(250);
    expect(text.initialHeight).toBe(140);
    expect(text.position).toEqual({ x: 1, y: 2 });

    const link = kindByDocumentType("link")!.create({ x: 0, y: 0 });
    expect(link.type).toBe("canvasLink");
    expect(link.style).toMatchObject({ width: 260, height: 100 });
    expect(link.width).toBe(260);
    expect(link.height).toBe(100);

    const group = kindByDocumentType("group")!.create({ x: 0, y: 0 });
    expect(group.type).toBe("canvasGroup");
    expect(group.style).toMatchObject({ width: 400, height: 300, zIndex: -1 });
    expect(group.width).toBe(400);
    expect(group.height).toBe(300);

    const file = kindByDocumentType("file")!.create({ x: 0, y: 0 });
    expect(file.type).toBe("canvasFile");
    expect(file.style).toMatchObject({ width: 300, height: 220 });
    expect(file.width).toBe(300);
    expect(file.height).toBe(220);
  });

  it("routes plain text to the text kind", () => {
    expect(kindForContent({ kind: "text", text: "hello" })?.documentType).toBe(
      "text",
    );
  });

  it("routes URLs to the link kind, not the earlier-registered text kind", () => {
    // Registration order is routing priority, but the text kind's claim
    // must not swallow URLs — the link kind is registered after it.
    expect(
      kindForContent({ kind: "text", text: "https://example.com" })
        ?.documentType,
    ).toBe("link");
    expect(
      kindForContent({ kind: "text", text: "http://example.com" })
        ?.documentType,
    ).toBe("link");
  });

  it("routes paths and images to the file kind", () => {
    expect(
      kindForContent({ kind: "path", path: "notes/a.md" })?.documentType,
    ).toBe("file");
    expect(
      kindForContent({
        kind: "image",
        name: "shot.png",
        bytes: new Uint8Array([1]),
      })?.documentType,
    ).toBe("file");
    expect(
      kindForContent({ kind: "uri", uris: ["file:///a.png"] })?.documentType,
    ).toBe("file");
  });
});
