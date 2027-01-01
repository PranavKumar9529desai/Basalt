// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { CanvasNodeRenderer, type CanvasNodeRendererOptions } from "./nodeRenderer";
import { mountCanvasCardEditor } from "./cardEditor";
import type { CanvasNode } from "../types";

type TextNode = Extract<CanvasNode, { type: "text" }>;
type FileNode = Extract<CanvasNode, { type: "file" }>;
type LinkNode = Extract<CanvasNode, { type: "link" }>;
type GroupNode = Extract<CanvasNode, { type: "group" }>;

function textNode(id: string, patch: Partial<TextNode> = {}): TextNode {
  return { id, type: "text", text: `text ${id}`, x: 0, y: 0, width: 250, height: 60, ...patch };
}

function fileNode(id: string, file: string, patch: Partial<FileNode> = {}): FileNode {
  return { id, type: "file", file, x: 0, y: 0, width: 400, height: 400, ...patch };
}

function linkNode(id: string, url: string, patch: Partial<LinkNode> = {}): LinkNode {
  return { id, type: "link", url, x: 0, y: 0, width: 400, height: 400, ...patch };
}

function groupNode(id: string, width: number, height: number, patch: Partial<GroupNode> = {}): GroupNode {
  return { id, type: "group", label: `group ${id}`, x: 0, y: 0, width, height, ...patch };
}

const cleanups: Array<() => void> = [];

function mountRenderer(options: CanvasNodeRendererOptions = {}) {
  const canvas = document.createElement("div");
  document.body.appendChild(canvas);
  const renderer = new CanvasNodeRenderer(canvas, options);
  cleanups.push(() => {
    renderer.destroy();
    canvas.remove();
  });
  return { canvas, renderer };
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  document.body.replaceChildren();
});

describe("CanvasNodeRenderer attachment virtualization", () => {
  it("attaches at most 10 new nodes per sync and reports pending work", () => {
    const { canvas, renderer } = mountRenderer();
    const nodes = Array.from({ length: 15 }, (_, index) => textNode(`n${index}`, { x: index * 10 }));
    const first = renderer.sync(nodes, [], { zoom: 0 });
    expect(canvas.querySelectorAll(".canvas-node")).toHaveLength(10);
    expect(first.hasMoreToAttach).toBe(true);
    const second = renderer.sync(nodes, [], { zoom: 0 });
    expect(canvas.querySelectorAll(".canvas-node")).toHaveLength(15);
    expect(second.hasMoreToAttach).toBe(false);
    expect(renderer.getNodeElement("n14")).not.toBeNull();
    expect(renderer.getNodeElement("n14")!.style.transform).toBe("translate(140px, 0px)");
  });

  it("renders an empty text card without an instructional label", () => {
    const { renderer } = mountRenderer();
    renderer.sync([textNode("empty", { text: "" })], [], { zoom: 0 });
    const preview = renderer.getNodeElement("empty")!.querySelector(".canvas-card-preview")!;
    expect(preview.textContent?.trim()).toBe("");
    expect(preview.querySelector(".canvas-card-empty")).toBeNull();
  });

  it("keeps the sole selected node mounted when it leaves the viewport", () => {
    const { renderer } = mountRenderer();
    const a = textNode("a");
    const b = textNode("b");
    renderer.sync([a, b], [], { zoom: 0, selectedIds: new Set(["a"]) });
    expect(renderer.getNodeElement("a")).not.toBeNull();
    renderer.sync([b], [], { zoom: 0, selectedIds: new Set(["a"]) });
    expect(renderer.getNodeElement("a")).not.toBeNull();
    renderer.sync([b], [], { zoom: 0 });
    expect(renderer.getNodeElement("a")).toBeNull();
  });

  it("protects an editing node while it is off-screen", () => {
    const { renderer } = mountRenderer();
    const a = textNode("a");
    const b = textNode("b");
    renderer.sync([a, b], [], { zoom: 0 });
    renderer.startEditing("a");
    renderer.sync([b], [], { zoom: 0 });
    expect(renderer.getNodeElement("a")).not.toBeNull();
    expect(renderer.getEditingNodeId()).toBe("a");
  });

  it("swaps text and markdown files for placeholders at zoom <= -1.7", () => {
    const loadFile = vi.fn((node: FileNode) =>
      node.file.endsWith(".md")
        ? { kind: "markdown" as const, content: "# Note" }
        : { kind: "media" as const, mediaType: "image" as const, url: "asset://img" },
    );
    const { renderer } = mountRenderer({ loadFile });
    const text = textNode("t", { text: "Hello world" });
    const md = fileNode("m", "notes/note.md");
    const image = fileNode("i", "assets/photo.png");
    const link = linkNode("l", "https://example.com");
    renderer.sync([text, md, image, link], [], { zoom: -1.8 });
    expect(renderer.getNodeElement("t")!.querySelector(".canvas-node-placeholder")).not.toBeNull();
    expect(renderer.getNodeElement("m")!.querySelector(".canvas-node-placeholder")).not.toBeNull();
    expect(renderer.getNodeElement("i")!.querySelector(".canvas-node-placeholder")).toBeNull();
    expect(renderer.getNodeElement("i")!.querySelector("img.canvas-file-image")).not.toBeNull();
    expect(renderer.getNodeElement("l")!.querySelector("iframe.canvas-link")).not.toBeNull();
    renderer.sync([text, md, image, link], [], { zoom: 0 });
    expect(renderer.getNodeElement("t")!.querySelector(".canvas-node-placeholder")).toBeNull();
    expect(renderer.getNodeElement("t")!.querySelector(".canvas-card-preview")!.textContent).toContain("Hello world");
    expect(renderer.getNodeElement("m")!.querySelector(".canvas-card-preview")!.textContent).toContain("Note");
  });
});

describe("CanvasNodeRenderer node chrome", () => {
  it("computes group zIndex from area and keeps cards monotonic", () => {
    const { canvas, renderer } = mountRenderer();
    const group = groupNode("g", 400, 300);
    const first = textNode("a");
    const second = textNode("b");
    renderer.sync([group, first, second], [], { zoom: 0 });
    const groupEl = renderer.getNodeElement("g")!;
    expect(groupEl.dataset.nodeType).toBe("group");
    expect(groupEl.classList.contains("canvas-node-group")).toBe(true);
    expect(renderer.getNodeElement("a")!.classList.contains("canvas-node-group")).toBe(false);
    expect(groupEl.style.zIndex).toBe(String(Math.round(-400 * 300)));
    const z1 = Number(renderer.getNodeElement("a")!.style.zIndex);
    const z2 = Number(renderer.getNodeElement("b")!.style.zIndex);
    expect(z2).toBeGreaterThan(z1);
    expect(Number(canvas.style.getPropertyValue("--canvas-z-interaction"))).toBeGreaterThan(z2);
    renderer.sync([group, first, second], [], { zoom: 0, selectedIds: new Set(["a"]) });
    const elevatedZ = Number(renderer.getNodeElement("a")!.style.zIndex);
    expect(elevatedZ).toBeGreaterThan(z2);
    expect(Number(canvas.style.getPropertyValue("--canvas-z-snap"))).toBeGreaterThan(elevatedZ);
    expect(Number(canvas.style.getPropertyValue("--canvas-z-marquee"))).toBeGreaterThan(elevatedZ);
    expect(Number(canvas.style.getPropertyValue("--canvas-z-interaction"))).toBeGreaterThan(elevatedZ);
    renderer.sync([textNode("g")], [], { zoom: 0 });
    expect(groupEl.classList.contains("canvas-node-group")).toBe(false);
  });

  it("renders a content blocker that hides only for a focused card", () => {
    const { renderer } = mountRenderer();
    const node = textNode("t");
    renderer.sync([node], [], { zoom: 0 });
    const blocker = renderer.getNodeElement("t")!.querySelector(".canvas-node-content-blocker") as HTMLDivElement;
    expect(blocker).not.toBeNull();
    expect(blocker.style.display).toBe("block");
    renderer.sync([node], [], { zoom: 0, selectedIds: new Set(["t"]) });
    expect(blocker.style.display).toBe("none");
    expect(renderer.getNodeElement("t")!.classList.contains("is-focused")).toBe(true);
  });

  it("renders file and link labels above the card and opens them on click", () => {
    const onOpenFile = vi.fn();
    const onOpenUrl = vi.fn();
    const { renderer } = mountRenderer({
      loadFile: () => ({ kind: "unsupported" }),
      onOpenFile,
      onOpenUrl,
    });
    const file = fileNode("f", "notes/plan.md");
    const link = linkNode("l", "https://example.com/page");
    renderer.sync([file, link], [], { zoom: 0 });
    const fileLabel = renderer.getNodeElement("f")!.querySelector(".canvas-node-label") as HTMLElement;
    const linkLabel = renderer.getNodeElement("l")!.querySelector(".canvas-node-label") as HTMLElement;
    expect(fileLabel.parentElement).toBe(renderer.getNodeElement("f"));
    expect(fileLabel.textContent).toBe("plan");
    expect(linkLabel.textContent).toBe("example.com");
    fileLabel.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    linkLabel.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onOpenFile).toHaveBeenCalledWith(file);
    expect(onOpenUrl).toHaveBeenCalledWith(link);
  });
});

describe("CanvasNodeRenderer media and editing", () => {
  it("calls onAutoResize with aspect-fit dimensions for images and video", () => {
    const resized: Array<[string, number, number]> = [];
    const { renderer } = mountRenderer({
      loadFile: (node) =>
        node.file.endsWith(".mp4")
          ? { kind: "media", mediaType: "video", url: "asset://clip.mp4" }
          : { kind: "media", mediaType: "image", url: "asset://photo.png" },
      onAutoResize: (id, width, height) => resized.push([id, width, height]),
    });
    const image = fileNode("img", "assets/photo.png");
    const video = fileNode("vid", "assets/clip.mp4");
    renderer.sync([image, video], [], { zoom: 0 });
    const img = renderer.getNodeElement("img")!.querySelector("img")!;
    Object.defineProperty(img, "naturalWidth", { value: 800, configurable: true });
    Object.defineProperty(img, "naturalHeight", { value: 400, configurable: true });
    img.dispatchEvent(new Event("load"));
    expect(resized).toContainEqual(["img", 400, 200]);
    expect(renderer.getNodeElement("img")!.style.aspectRatio).toMatch(/^2(?:\s*\/\s*1)?$/);
    img.dispatchEvent(new Event("load"));
    expect(resized.filter(([id]) => id === "img")).toHaveLength(1);
    const vid = renderer.getNodeElement("vid")!.querySelector("video")!;
    Object.defineProperty(vid, "videoWidth", { value: 720, configurable: true });
    Object.defineProperty(vid, "videoHeight", { value: 1280, configurable: true });
    vid.dispatchEvent(new Event("loadedmetadata"));
    expect(resized).toContainEqual(["vid", 225, 400]);
  });

  it("resizes audio height to clientHeight or 42", () => {
    const onAutoResize = vi.fn();
    const { renderer } = mountRenderer({
      loadFile: () => ({ kind: "media", mediaType: "audio", url: "asset://voice.mp3" }),
      onAutoResize,
    });
    const audioNode = fileNode("aud", "assets/voice.mp3", { width: 400, height: 50 });
    renderer.sync([audioNode], [], { zoom: 0 });
    const audio = renderer.getNodeElement("aud")!.querySelector("audio")!;
    audio.dispatchEvent(new Event("loadedmetadata"));
    expect(onAutoResize).toHaveBeenCalledWith("aud", 400, 42);
  });

  it("mounts the CM6 editor on text edit and commits on Escape", () => {
    const onTextCommit = vi.fn();
    const onEditingChange = vi.fn();
    const { renderer } = mountRenderer({ onTextCommit, onEditingChange });
    const node = textNode("t", { text: "Before" });
    renderer.sync([node], [], { zoom: 0 });
    renderer.startEditing("t");
    expect(renderer.getEditingNodeId()).toBe("t");
    expect(onEditingChange).toHaveBeenLastCalledWith("t");
    const nodeEl = renderer.getNodeElement("t")!;
    const editorEl = nodeEl.querySelector(".cm-editor") as HTMLElement;
    expect(editorEl).not.toBeNull();
    expect(nodeEl.classList.contains("is-editing")).toBe(true);
    const view = EditorView.findFromDOM(editorEl);
    expect(view).not.toBeNull();
    view!.dispatch({ changes: { from: 0, to: view!.state.doc.length, insert: "After" } });
    const content = nodeEl.querySelector(".cm-content") as HTMLElement;
    content.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onTextCommit).toHaveBeenCalledWith("t", "After");
    expect(renderer.getEditingNodeId()).toBeNull();
    expect(onEditingChange).toHaveBeenLastCalledWith(null);
    expect(nodeEl.querySelector(".cm-editor")).toBeNull();
    expect(nodeEl.querySelector(".canvas-card-preview")!.textContent).toContain("After");
  });

  it("edits the group label inline and commits on Enter", () => {
    const onGroupLabelCommit = vi.fn();
    const { renderer } = mountRenderer({ onGroupLabelCommit });
    const node = groupNode("g", 400, 400, { label: "Old" });
    renderer.sync([node], [], { zoom: 0 });
    const label = renderer.getNodeElement("g")!.querySelector(".canvas-group-label") as HTMLDivElement;
    expect(label.textContent).toBe("Old");
    expect(label.contentEditable).toBe("false");
    renderer.startEditing("g");
    expect(renderer.getEditingNodeId()).toBe("g");
    expect(label.contentEditable).toBe("true");
    label.textContent = "New Group";
    label.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onGroupLabelCommit).toHaveBeenCalledWith("g", "New Group");
    expect(renderer.getEditingNodeId()).toBeNull();
    expect(label.contentEditable).toBe("false");
    expect(label.textContent).toBe("New Group");
  });

  it("hides empty group labels and reveals them while editing", () => {
    const onGroupLabelCommit = vi.fn();
    const { renderer } = mountRenderer({ onGroupLabelCommit });
    const node = groupNode("g", 300, 200, { label: "" });
    renderer.sync([node], [], { zoom: 0 });
    const label = renderer.getNodeElement("g")!.querySelector(".canvas-group-label") as HTMLDivElement;
    expect(label.style.display).toBe("none");
    renderer.startEditing("g");
    expect(label.contentEditable).toBe("true");
    expect(label.style.display).toBe("");
    label.textContent = "Named group";
    label.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onGroupLabelCommit).toHaveBeenCalledWith("g", "Named group");
    expect(label.style.display).toBe("");
  });

  it("starts editing a group label as soon as the created node mounts", () => {
    const { renderer } = mountRenderer();
    renderer.startEditing("g");
    expect(renderer.getEditingNodeId()).toBeNull();
    renderer.sync([groupNode("g", 400, 400, { label: "Untitled group" })], [], { zoom: 0 });
    const label = renderer.getNodeElement("g")!.querySelector(".canvas-group-label") as HTMLDivElement;
    expect(renderer.getEditingNodeId()).toBe("g");
    expect(label.contentEditable).toBe("true");
    expect(label.textContent).toBe("Untitled group");
    expect(document.activeElement).toBe(label);
    expect(window.getSelection()?.toString()).toBe("Untitled group");
  });

  it("commits active editing on blurAll", () => {
    const onTextCommit = vi.fn();
    const { renderer } = mountRenderer({ onTextCommit });
    const node = textNode("t", { text: "Draft" });
    renderer.sync([node], [], { zoom: 0 });
    renderer.startEditing("t");
    renderer.blurAll();
    expect(onTextCommit).toHaveBeenCalledWith("t", "Draft");
    expect(renderer.getEditingNodeId()).toBeNull();
  });
});

describe("mountCanvasCardEditor", () => {
  it("returns value, focuses at caret, and cancels on destroy before commit", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const onCommit = vi.fn();
    const onCancel = vi.fn();
    const editor = mountCanvasCardEditor(host, { initialText: "hello", onCommit, onCancel });
    expect(editor.getValue()).toBe("hello");
    editor.focus(2);
    editor.destroy();
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("commits on focusout", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const onCommit = vi.fn();
    const editor = mountCanvasCardEditor(host, { initialText: "blur value", onCommit });
    const content = host.querySelector(".cm-content") as HTMLElement;
    content.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body }));
    expect(onCommit).toHaveBeenCalledWith("blur value");
    editor.destroy();
  });
});
