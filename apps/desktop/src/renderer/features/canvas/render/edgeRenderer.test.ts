// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanvasEdge, CanvasNode } from "../types";
import { computeEdgeBezier, nodeBBox, sideMidpoint } from "../engine/geometry";
import { CanvasEdgeRenderer } from "./edgeRenderer";

function textNode(
  id: string,
  x: number,
  y: number,
  width = 100,
  height = 100,
): CanvasNode {
  return { id, type: "text", text: id, x, y, width, height };
}

function edge(
  id: string,
  fromNode: string,
  toNode: string,
  patch: Partial<CanvasEdge> = {},
): CanvasEdge {
  return { id, fromNode, toNode, ...patch };
}

function nodeGetter(nodes: readonly CanvasNode[]) {
  const map = new Map(nodes.map((node) => [node.id, node]));
  return (id: string) => map.get(id);
}

describe("CanvasEdgeRenderer", () => {
  let canvasEl: HTMLDivElement;
  let labelChangeSpy: (edgeId: string, text: string, commit: boolean) => void;
  let renderer: CanvasEdgeRenderer;

  beforeEach(() => {
    canvasEl = document.createElement("div");
    document.body.appendChild(canvasEl);
    labelChangeSpy = vi.fn();
    renderer = new CanvasEdgeRenderer(canvasEl, {
      onLabelChange: (edgeId, text, commit) => {
        labelChangeSpy(edgeId, text, commit);
      },
    });
  });

  afterEach(() => {
    renderer.destroy();
    canvasEl.remove();
  });

  it("creates two canvas-edges SVG layers inside the canvas container", () => {
    const layers = canvasEl.querySelectorAll("svg.canvas-edges");
    expect(layers).toHaveLength(2);
    expect(layers[0]).toBe(renderer.edgeContainerEl);
    expect(layers[1]).toBe(renderer.edgeEndContainerEl);
    expect(renderer.edgeContainerEl.parentElement).toBe(canvasEl);
    expect(renderer.edgeEndContainerEl.parentElement).toBe(canvasEl);
  });

  it("renders per-edge groups with interaction and display paths", () => {
    const nodes = [textNode("a", 0, 0), textNode("b", 300, 0)];
    const item = edge("e1", "a", "b", {
      fromSide: "right",
      toSide: "left",
    });
    renderer.sync([item], nodeGetter(nodes), new Set(), new Set());

    const group = renderer.edgeContainerEl.querySelector<SVGGElement>(
      'g[data-edge-id="e1"]',
    );
    expect(group).not.toBeNull();
    const interaction = group!.querySelector<SVGPathElement>(
      "path.canvas-interaction-path",
    );
    const display = group!.querySelector<SVGPathElement>(
      "path.canvas-display-path",
    );
    expect(interaction).not.toBeNull();
    expect(display).not.toBeNull();

    const fromBox = nodeBBox(nodes[0]!);
    const toBox = nodeBBox(nodes[1]!);
    const bezier = computeEdgeBezier(
      sideMidpoint(fromBox, "right"),
      "right",
      sideMidpoint(toBox, "left"),
      "left",
      "none",
      "arrow",
    );
    expect(interaction!.getAttribute("d")).toBe(bezier.path);
    expect(display!.getAttribute("d")).toBe(bezier.path);
    expect(bezier.path).toContain("M100 50 L107 50");
  });

  it("renders arrowheads for fromEnd/toEnd with side rotations and evicts stale edges", () => {
    const vertical = [textNode("a", 0, 0), textNode("b", 0, 300)];
    const bidirectional = edge("e1", "a", "b", {
      fromSide: "top",
      toSide: "bottom",
      fromEnd: "arrow",
      toEnd: "arrow",
    });
    renderer.sync([bidirectional], nodeGetter(vertical), new Set(), new Set());

    const endGroup = renderer.edgeEndContainerEl.querySelector<SVGGElement>(
      'g[data-edge-end-id="e1"]',
    );
    expect(endGroup).not.toBeNull();
    const polygons = endGroup!.querySelectorAll<SVGPolygonElement>(
      "polygon.canvas-path-end",
    );
    expect(polygons).toHaveLength(2);
    expect(polygons[0]!.getAttribute("points")).toBe(
      "0,0 6.5,10.4 -6.5,10.4",
    );
    expect(polygons[0]!.getAttribute("data-end")).toBe("from");
    const fromWrap = endGroup!.querySelector<SVGGElement>('g[data-arrow-end="from"]')!;
    const toWrap = endGroup!.querySelector<SVGGElement>('g[data-arrow-end="to"]')!;
    expect(fromWrap.style.transform).toContain("translate(50px, 0px)");
    expect(fromWrap.style.transform).toContain("rotate(180deg)");
    expect(polygons[1]!.getAttribute("data-end")).toBe("to");
    expect(toWrap.style.transform).toContain("translate(50px, 400px)");
    expect(toWrap.style.transform).toContain("rotate(0deg)");
    expect(polygons[0]!.style.transform).not.toContain("scale(");

    const horizontal = [textNode("a", 0, 0), textNode("b", 300, 0)];
    const leftRight = edge("e1", "a", "b", {
      fromSide: "right",
      toSide: "left",
      fromEnd: "arrow",
      toEnd: "arrow",
    });
    renderer.sync(
      [leftRight],
      nodeGetter(horizontal),
      new Set(["e1"]),
      new Set(),
    );
    expect(
      endGroup!.querySelector<SVGGElement>('g[data-arrow-end="from"]')!.style.transform,
    ).toContain("rotate(270deg)");
    expect(
      endGroup!.querySelector<SVGGElement>('g[data-arrow-end="to"]')!.style.transform,
    ).toContain("rotate(90deg)");

    const none = edge("e1", "a", "b", {
      fromSide: "right",
      toSide: "left",
      fromEnd: "none",
      toEnd: "none",
    });
    renderer.sync([none], nodeGetter(horizontal), new Set(["e1"]), new Set());
    expect(
      endGroup!.querySelectorAll("polygon.canvas-path-end"),
    ).toHaveLength(0);
    const display = renderer.edgeContainerEl.querySelector<SVGPathElement>(
      'g[data-edge-id="e1"] path.canvas-display-path',
    )!;
    expect(display.getAttribute("d")).toContain("M293 50 L300 50");

    renderer.sync([], nodeGetter(horizontal), new Set(), new Set());
    expect(
      renderer.edgeContainerEl.querySelector('[data-edge-id="e1"]'),
    ).toBeNull();
    expect(
      renderer.edgeEndContainerEl.querySelector('[data-edge-end-id="e1"]'),
    ).toBeNull();
  });

  it("renders and clears a transient draft edge preview", () => {
    renderer.setDraftEdge({
      fromPt: { x: 0, y: 0 },
      fromSide: "right",
      toPt: { x: 200, y: 0 },
      toSide: "left",
      color: "4",
    });

    const draftGroup = renderer.edgeContainerEl.querySelector<SVGGElement>(
      "g[data-draft-edge]",
    );
    expect(draftGroup).not.toBeNull();
    const paths = draftGroup!.querySelectorAll<SVGPathElement>(
      "path.canvas-display-path, path.canvas-interaction-path",
    );
    expect(paths).toHaveLength(2);
    const bezier = computeEdgeBezier(
      { x: 0, y: 0 },
      "right",
      { x: 200, y: 0 },
      "left",
      "none",
      "arrow",
    );
    expect(paths[0]!.getAttribute("d")).toBe(bezier.path);
    expect(paths[1]!.getAttribute("d")).toBe(bezier.path);
    expect(draftGroup!.style.getPropertyValue("--canvas-color")).toContain(
      "--sat-accent-green",
    );
    expect(draftGroup!.classList.contains("is-themed")).toBe(true);

    const draftEnds = renderer.edgeEndContainerEl.querySelector<SVGGElement>(
      "g[data-draft-edge-end]",
    );
    expect(draftEnds).not.toBeNull();
    const toArrow = draftEnds!.querySelector<SVGPolygonElement>(
      'polygon[data-end="to"]',
    );
    expect(toArrow).not.toBeNull();
    expect(
      draftEnds!.querySelector<SVGGElement>('g[data-arrow-end="to"]')!.style.transform,
    ).toContain("rotate(90deg)");

    renderer.setDraftEdge({
      fromPt: { x: 0, y: 0 },
      fromSide: "top",
      toPt: { x: 0, y: 200 },
      toSide: "bottom",
      fromEnd: "arrow",
      toEnd: "none",
    });
    expect(
      draftEnds!.querySelector('polygon[data-end="from"]'),
    ).not.toBeNull();
    expect(draftEnds!.querySelector('polygon[data-end="to"]')).toBeNull();

    renderer.setDraftEdge(null);
    expect(renderer.edgeContainerEl.querySelector("[data-draft-edge]")).toBeNull();
    expect(
      renderer.edgeEndContainerEl.querySelector("[data-draft-edge-end]"),
    ).toBeNull();
  });

  it("updates selection and theme classes without requiring dirty paths", () => {
    const nodes = [textNode("a", 0, 0), textNode("b", 300, 0)];
    const themed = edge("e1", "a", "b", {
      fromSide: "right",
      toSide: "left",
      color: "1",
    });
    renderer.sync([themed], nodeGetter(nodes), new Set(), new Set(["e1"]));

    const group = renderer.edgeContainerEl.querySelector<SVGGElement>(
      'g[data-edge-id="e1"]',
    )!;
    const endGroup = renderer.edgeEndContainerEl.querySelector<SVGGElement>(
      'g[data-edge-end-id="e1"]',
    )!;
    expect(group.classList.contains("is-focused")).toBe(true);
    expect(endGroup.classList.contains("is-focused")).toBe(true);
    expect(group.classList.contains("is-themed")).toBe(true);
    expect(endGroup.classList.contains("is-themed")).toBe(true);
    expect(group.style.getPropertyValue("--canvas-color")).toContain(
      "--sat-accent-red",
    );
    expect(endGroup.style.getPropertyValue("--canvas-color")).toContain(
      "--sat-accent-red",
    );

    const plain = edge("e1", "a", "b", {
      fromSide: "right",
      toSide: "left",
    });
    renderer.sync([plain], nodeGetter(nodes), new Set(), new Set());
    expect(group.classList.contains("is-focused")).toBe(false);
    expect(endGroup.classList.contains("is-focused")).toBe(false);
    expect(group.classList.contains("is-themed")).toBe(false);
    expect(endGroup.classList.contains("is-themed")).toBe(false);
    expect(group.style.getPropertyValue("--canvas-color")).toBe(
      "var(--sat-accent-fill)",
    );
  });

  it("updates path geometry when an edge or its node is dirty", () => {
    const nodes = [textNode("a", 0, 0), textNode("b", 300, 0)];
    const item = edge("e1", "a", "b", {
      fromSide: "right",
      toSide: "left",
    });
    renderer.sync([item], nodeGetter(nodes), new Set(), new Set());
    const display = renderer.edgeContainerEl.querySelector<SVGPathElement>(
      'g[data-edge-id="e1"] path.canvas-display-path',
    )!;
    const initial = display.getAttribute("d");

    nodes[1] = textNode("b", 500, 0);
    renderer.sync([item], nodeGetter(nodes), new Set(), new Set());
    expect(display.getAttribute("d")).toBe(initial);

    renderer.sync([item], nodeGetter(nodes), new Set(["b"]), new Set());
    const expected = computeEdgeBezier(
      { x: 100, y: 50 },
      "right",
      { x: 500, y: 50 },
      "left",
      "none",
      "arrow",
    );
    expect(display.getAttribute("d")).toBe(expected.path);
    expect(display.getAttribute("d")).not.toBe(initial);
  });

  it("renders existing labels and supports inline editing with live updates and commit", () => {
    const nodes = [textNode("a", 0, 0), textNode("b", 300, 0)];
    const item = edge("e1", "a", "b", {
      fromSide: "right",
      toSide: "left",
      label: "hello",
    });
    renderer.sync([item], nodeGetter(nodes), new Set(), new Set());
    const wrapper = canvasEl.querySelector<HTMLDivElement>(
      ".canvas-path-label-wrapper",
    );
    const label = canvasEl.querySelector<HTMLDivElement>(".canvas-path-label");
    expect(wrapper).not.toBeNull();
    expect(label).not.toBeNull();
    expect(label!.textContent).toBe("hello");
    expect(label!.getAttribute("contenteditable")).toBe("false");
    expect(wrapper!.style.transform).toBe("translate(200px, 50px)");

    renderer.editLabel("e1", { x: 190, y: 45 });
    expect(label!.getAttribute("contenteditable")).toBe("true");
    expect(label!.classList.contains("is-editing")).toBe(true);
    expect(document.activeElement).toBe(label);

    label!.textContent = "updated";
    label!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(labelChangeSpy).toHaveBeenLastCalledWith("e1", "updated", false);

    label!.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(labelChangeSpy).not.toHaveBeenCalledWith("e1", "updated", true);

    label!.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        shiftKey: false,
        bubbles: true,
      }),
    );
    expect(labelChangeSpy).toHaveBeenLastCalledWith("e1", "updated", true);
    expect(label!.getAttribute("contenteditable")).toBe("false");
    expect(label!.classList.contains("is-editing")).toBe(false);
    expect(wrapper!.isConnected).toBe(true);
  });

  it("commits on blur and removes an empty label wrapper", () => {
    const nodes = [textNode("a", 0, 0), textNode("b", 300, 0)];
    const item = edge("e1", "a", "b", {
      fromSide: "right",
      toSide: "left",
    });
    renderer.sync([item], nodeGetter(nodes), new Set(), new Set());
    expect(canvasEl.querySelector(".canvas-path-label-wrapper")).toBeNull();

    renderer.editLabel("e1");
    const label = canvasEl.querySelector<HTMLDivElement>(".canvas-path-label");
    const wrapper = canvasEl.querySelector<HTMLDivElement>(
      ".canvas-path-label-wrapper",
    );
    expect(label).not.toBeNull();
    expect(label!.getAttribute("contenteditable")).toBe("true");

    label!.textContent = "draft";
    label!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(labelChangeSpy).toHaveBeenLastCalledWith("e1", "draft", false);
    label!.dispatchEvent(new FocusEvent("blur"));
    expect(labelChangeSpy).toHaveBeenLastCalledWith("e1", "draft", true);
    expect(wrapper!.isConnected).toBe(true);

    renderer.editLabel("e1");
    label!.textContent = "";
    label!.dispatchEvent(new Event("input", { bubbles: true }));
    label!.dispatchEvent(new FocusEvent("blur"));
    expect(labelChangeSpy).toHaveBeenLastCalledWith("e1", "", true);
    expect(canvasEl.querySelector(".canvas-path-label-wrapper")).toBeNull();
  });

  it("blurLabels commits active edits and destroy removes layers and labels", () => {
    const nodes = [textNode("a", 0, 0), textNode("b", 300, 0)];
    const item = edge("e1", "a", "b", {
      fromSide: "right",
      toSide: "left",
    });
    renderer.sync([item], nodeGetter(nodes), new Set(), new Set());
    renderer.editLabel("e1");
    const label = canvasEl.querySelector<HTMLDivElement>(".canvas-path-label")!;
    label.textContent = "committed";
    label.dispatchEvent(new Event("input", { bubbles: true }));
    renderer.blurLabels();
    expect(labelChangeSpy).toHaveBeenLastCalledWith("e1", "committed", true);
    expect(label.getAttribute("contenteditable")).toBe("false");

    renderer.setDraftEdge({
      fromPt: { x: 0, y: 0 },
      fromSide: "right",
      toPt: { x: 50, y: 0 },
      toSide: "left",
    });
    renderer.destroy();
    expect(canvasEl.querySelectorAll("svg").length).toBe(0);
    expect(canvasEl.querySelector(".canvas-path-label-wrapper")).toBeNull();
    expect(canvasEl.querySelector("[data-draft-edge]")).toBeNull();
  });
});
