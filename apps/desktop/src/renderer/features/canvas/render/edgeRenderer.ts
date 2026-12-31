// Pure-TS dual-SVG edge renderer for the native Canvas engine.
import type { CanvasEdge, CanvasNode, Side } from "../types";
import {
  computeEdgeBezier,
  inferSide,
  nodeBBox,
  sideMidpoint,
  type EdgeBezier,
  type EdgeEnd,
  type Point,
} from "../engine/geometry";
import { resolveCanvasColor } from "../lib/colors";

const SVG_NS = "http://www.w3.org/2000/svg";
const DEFAULT_FROM_END: EdgeEnd = "none";
const DEFAULT_TO_END: EdgeEnd = "arrow";
const DEFAULT_EDGE_COLOR = "var(--sat-accent-fill)";
const ARROW_POINTS = "0,0 6.5,10.4 -6.5,10.4";
const SIDE_ROTATION: Readonly<Record<Side, number>> = Object.freeze({ top: 180, bottom: 0, left: 90, right: 270 });

export interface CanvasEdgeDraft {
  fromPt: Point;
  fromSide: Side;
  toPt: Point;
  toSide: Side;
  fromEnd?: EdgeEnd;
  toEnd?: EdgeEnd;
  color?: string;
}

export type CanvasLabelChangeHandler = (edgeId: string, text: string, commit: boolean) => void;

export interface CanvasEdgeRendererOptions {
  onLabelChange?: CanvasLabelChangeHandler;
}

interface EdgeEntry {
  edge: CanvasEdge;
  group: SVGGElement;
  endGroup: SVGGElement;
  interactionPath: SVGPathElement;
  displayPath: SVGPathElement;
  bezier: EdgeBezier | null;
  labelWrapper: HTMLDivElement | null;
  labelEl: HTMLDivElement | null;
  editing: boolean;
}

interface DraftEntry {
  group: SVGGElement;
  endGroup: SVGGElement;
  interactionPath: SVGPathElement;
  displayPath: SVGPathElement;
}

function createSvgElement<K extends keyof SVGElementTagNameMap>(
  doc: Document,
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const el = doc.createElementNS(SVG_NS, tag) as SVGElementTagNameMap[K];
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
}

export class CanvasEdgeRenderer {
  readonly edgeContainerEl: SVGSVGElement;
  readonly edgeEndContainerEl: SVGSVGElement;
  onLabelChange?: CanvasLabelChangeHandler;

  private readonly canvasEl: HTMLElement;
  private readonly edges = new Map<string, EdgeEntry>();
  private editingEntry: EdgeEntry | null = null;
  private draft: DraftEntry | null = null;

  constructor(
    canvasEl: HTMLElement,
    options: CanvasEdgeRendererOptions | CanvasLabelChangeHandler = {},
  ) {
    this.canvasEl = canvasEl;
    this.onLabelChange =
      typeof options === "function" ? options : options.onLabelChange;
    const doc = canvasEl.ownerDocument;
    this.edgeContainerEl = createSvgElement(doc, "svg", { class: "canvas-edges" });
    this.edgeEndContainerEl = createSvgElement(doc, "svg", { class: "canvas-edges" });
    canvasEl.appendChild(this.edgeContainerEl);
    canvasEl.appendChild(this.edgeEndContainerEl);
  }

  sync(
    visibleEdges: readonly CanvasEdge[],
    getNode: (id: string) => CanvasNode | undefined,
    dirtyIds: ReadonlySet<string>,
    selectedIds: ReadonlySet<string>,
  ): void {
    const seen = new Set<string>();
    for (const edge of visibleEdges) {
      const fromNode = getNode(edge.fromNode);
      const toNode = getNode(edge.toNode);
      if (!fromNode || !toNode) continue;
      seen.add(edge.id);
      let entry = this.edges.get(edge.id);
      const isNew = !entry;
      if (!entry) {
        entry = this.createEntry(edge);
        this.edges.set(edge.id, entry);
      }
      entry.edge = edge;
      const dirty =
        isNew ||
        dirtyIds.has(edge.id) ||
        dirtyIds.has(edge.fromNode) ||
        dirtyIds.has(edge.toNode);
      if (dirty) this.updateGeometry(entry, fromNode, toNode);
      this.updateAppearance(entry);
      this.updateSelection(entry, selectedIds.has(edge.id));
      this.syncLabel(entry);
    }
    for (const [id, entry] of Array.from(this.edges)) {
      if (seen.has(id)) continue;
      this.removeEntry(entry);
      this.edges.delete(id);
    }
  }

  setDraftEdge(draft: CanvasEdgeDraft | null): void {
    if (!draft) {
      if (this.draft) {
        this.draft.group.remove();
        this.draft.endGroup.remove();
        this.draft = null;
      }
      return;
    }
    const doc = this.canvasEl.ownerDocument;
    if (!this.draft) {
      const group = createSvgElement(doc, "g", {
        class: "canvas-edge is-draft",
        "data-draft-edge": "true",
        "data-edge-id": "__draft__",
      });
      const interactionPath = createSvgElement(doc, "path", { class: "canvas-interaction-path" });
      const displayPath = createSvgElement(doc, "path", { class: "canvas-display-path" });
      group.appendChild(interactionPath);
      group.appendChild(displayPath);
      this.edgeContainerEl.appendChild(group);
      const endGroup = createSvgElement(doc, "g", {
        class: "canvas-edge is-draft",
        "data-draft-edge-end": "true",
        "data-edge-end-id": "__draft__",
      });
      this.edgeEndContainerEl.appendChild(endGroup);
      this.draft = { group, endGroup, interactionPath, displayPath };
    }
    const fromEnd = draft.fromEnd ?? DEFAULT_FROM_END;
    const toEnd = draft.toEnd ?? DEFAULT_TO_END;
    const bezier = computeEdgeBezier(
      draft.fromPt, draft.fromSide, draft.toPt, draft.toSide, fromEnd, toEnd,
    );
    this.draft.interactionPath.setAttribute("d", bezier.path);
    this.draft.displayPath.setAttribute("d", bezier.path);
    const color = resolveCanvasColor(draft.color, DEFAULT_EDGE_COLOR);
    this.applyColor(this.draft.group, this.draft.endGroup, color, Boolean(draft.color));
    this.syncArrow(this.draft.endGroup, "from", draft.fromPt, draft.fromSide, fromEnd);
    this.syncArrow(this.draft.endGroup, "to", draft.toPt, draft.toSide, toEnd);
  }

  editLabel(edgeId: string, caretPoint?: { x: number; y: number }): void {
    const entry = this.edges.get(edgeId);
    if (!entry) return;
    if (this.editingEntry && this.editingEntry !== entry) {
      this.finishEditing(this.editingEntry);
    }
    this.ensureLabel(entry);
    const labelEl = entry.labelEl;
    if (!labelEl) return;
    entry.editing = true;
    this.editingEntry = entry;
    labelEl.setAttribute("contenteditable", "true");
    labelEl.classList.add("is-editing");
    this.positionLabel(entry);
    labelEl.focus();
    const selection = labelEl.ownerDocument.getSelection();
    if (!selection) return;
    selection.removeAllRanges();
    const range = this.caretRange(labelEl, caretPoint);
    if (range) selection.addRange(range);
  }

  blurLabels(): void {
    for (const entry of Array.from(this.edges.values())) {
      if (!entry.editing) continue;
      entry.labelEl?.blur();
      if (entry.editing) this.finishEditing(entry);
    }
  }

  destroy(): void {
    for (const entry of Array.from(this.edges.values())) this.removeEntry(entry);
    this.edges.clear();
    this.editingEntry = null;
    if (this.draft) {
      this.draft.group.remove();
      this.draft.endGroup.remove();
      this.draft = null;
    }
    this.edgeContainerEl.remove();
    this.edgeEndContainerEl.remove();
  }

  private createEntry(edge: CanvasEdge): EdgeEntry {
    const doc = this.canvasEl.ownerDocument;
    const group = createSvgElement(doc, "g", { "data-edge-id": edge.id });
    const interactionPath = createSvgElement(doc, "path", { class: "canvas-interaction-path" });
    const displayPath = createSvgElement(doc, "path", { class: "canvas-display-path" });
    group.appendChild(interactionPath);
    group.appendChild(displayPath);
    this.edgeContainerEl.appendChild(group);
    const endGroup = createSvgElement(doc, "g", { "data-edge-end-id": edge.id });
    this.edgeEndContainerEl.appendChild(endGroup);
    return {
      edge,
      group,
      endGroup,
      interactionPath,
      displayPath,
      bezier: null,
      labelWrapper: null,
      labelEl: null,
      editing: false,
    };
  }

  private updateGeometry(
    entry: EdgeEntry,
    fromNode: CanvasNode,
    toNode: CanvasNode,
  ): void {
    const fromBox = nodeBBox(fromNode);
    const toBox = nodeBBox(toNode);
    const fromSide = entry.edge.fromSide ?? inferSide(fromBox, toBox);
    const toSide = entry.edge.toSide ?? inferSide(toBox, fromBox);
    const fromAnchor = sideMidpoint(fromBox, fromSide);
    const toAnchor = sideMidpoint(toBox, toSide);
    const fromEnd = entry.edge.fromEnd ?? DEFAULT_FROM_END;
    const toEnd = entry.edge.toEnd ?? DEFAULT_TO_END;
    const bezier = computeEdgeBezier(
      fromAnchor, fromSide, toAnchor, toSide, fromEnd, toEnd,
    );
    entry.bezier = bezier;
    entry.interactionPath.setAttribute("d", bezier.path);
    entry.displayPath.setAttribute("d", bezier.path);
    this.syncArrow(entry.endGroup, "from", fromAnchor, fromSide, fromEnd);
    this.syncArrow(entry.endGroup, "to", toAnchor, toSide, toEnd);
  }

  private updateAppearance(entry: EdgeEntry): void {
    const color = resolveCanvasColor(entry.edge.color, DEFAULT_EDGE_COLOR);
    this.applyColor(entry.group, entry.endGroup, color, Boolean(entry.edge.color));
    this.syncLabelPresentation(entry);
  }

  private applyColor(
    group: SVGGElement,
    endGroup: SVGGElement,
    color: string,
    themed: boolean,
  ): void {
    group.style.setProperty("--canvas-color", color);
    endGroup.style.setProperty("--canvas-color", color);
    group.classList.toggle("is-themed", themed);
    endGroup.classList.toggle("is-themed", themed);
  }

  private updateSelection(entry: EdgeEntry, selected: boolean): void {
    entry.group.classList.toggle("is-focused", selected);
    entry.endGroup.classList.toggle("is-focused", selected);
  }

  private syncArrow(
    endGroup: SVGGElement,
    endName: "from" | "to",
    anchor: Point,
    side: Side,
    end: EdgeEnd,
  ): void {
    // The translate+rotate lives on a per-end wrapper <g> while the polygon
    // keeps the CSS counter-zoom `scale`. Putting both on the polygon makes the
    // standalone `scale` property compose outside the translate, multiplying
    // the anchor coordinates and detaching the arrow from the path (worse at
    // non-1 zoom). Obsidian uses the same wrapper-g structure.
    const wrapperSelector = `g[data-arrow-end="${endName}"]`;
    let wrapper = endGroup.querySelector<SVGGElement>(wrapperSelector);
    let polygon = endGroup.querySelector<SVGPolygonElement>(
      `polygon[data-end="${endName}"]`,
    );
    if (end !== "arrow") {
      wrapper?.remove();
      // A polygon left directly under endGroup by an older mount.
      if (polygon && polygon.parentNode === endGroup) polygon.remove();
      return;
    }
    const doc = this.canvasEl.ownerDocument;
    if (!wrapper) {
      wrapper = createSvgElement(doc, "g", {
        class: "canvas-path-end-transform",
        "data-arrow-end": endName,
      });
      endGroup.appendChild(wrapper);
    }
    if (!polygon) {
      polygon = createSvgElement(doc, "polygon", {
        class: "canvas-path-end",
        points: ARROW_POINTS,
        "data-end": endName,
      });
    }
    if (polygon.parentNode !== wrapper) wrapper.appendChild(polygon);
    polygon.setAttribute("points", ARROW_POINTS);
    wrapper.style.transform =
      `translate(${anchor.x}px, ${anchor.y}px) ` +
      `rotate(${SIDE_ROTATION[side]}deg)`;
  }

  private ensureLabel(entry: EdgeEntry): void {
    if (entry.labelWrapper && entry.labelEl) {
      if (!entry.labelWrapper.isConnected) {
        this.canvasEl.appendChild(entry.labelWrapper);
      }
      return;
    }
    const doc = this.canvasEl.ownerDocument;
    const wrapper = doc.createElement("div");
    wrapper.className = "canvas-path-label-wrapper";
    const label = doc.createElement("div");
    label.className = "canvas-path-label";
    label.setAttribute("contenteditable", "false");
    label.setAttribute("data-placeholder", "Add a label");
    label.textContent = entry.edge.label ?? "";
    label.addEventListener("input", () => {
      if (!entry.editing) return;
      this.onLabelChange?.(
        entry.edge.id,
        entry.labelEl?.textContent ?? "",
        false,
      );
    });
    label.addEventListener("keydown", (event) => {
      if (!entry.editing) return;
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        this.finishEditing(entry);
        entry.labelEl?.blur();
      }
    });
    label.addEventListener("blur", () => {
      if (!entry.editing) return;
      this.finishEditing(entry);
    });
    wrapper.appendChild(label);
    this.canvasEl.appendChild(wrapper);
    entry.labelWrapper = wrapper;
    entry.labelEl = label;
    this.syncLabelPresentation(entry);
    this.positionLabel(entry);
  }

  private syncLabel(entry: EdgeEntry): void {
    if (entry.editing) {
      this.positionLabel(entry);
      return;
    }
    const text = entry.edge.label ?? "";
    if (!text) {
      this.removeLabel(entry);
      return;
    }
    this.ensureLabel(entry);
    if (entry.labelEl && entry.labelEl.textContent !== text) {
      entry.labelEl.textContent = text;
    }
    entry.labelEl?.setAttribute("contenteditable", "false");
    entry.labelEl?.classList.remove("is-editing");
    this.positionLabel(entry);
    this.syncLabelPresentation(entry);
  }

  private positionLabel(entry: EdgeEntry): void {
    if (!entry.labelWrapper) return;
    const center = entry.bezier?.center ?? { x: 0, y: 0 };
    entry.labelWrapper.style.transform =
      `translate(${center.x}px, ${center.y}px)`;
  }

  private caretRange(
    labelEl: HTMLDivElement,
    caretPoint?: { x: number; y: number },
  ): Range | null {
    const doc = labelEl.ownerDocument;
    if (caretPoint) {
      const caret = (
        doc as Document & {
          caretRangeFromPoint?: (x: number, y: number) => Range | null;
        }
      ).caretRangeFromPoint;
      if (typeof caret === "function") {
        try {
          const range = caret.call(doc, caretPoint.x, caretPoint.y);
          if (range && labelEl.contains(range.startContainer)) return range;
        } catch {
          // Fall through to selecting the whole label when caret lookup fails.
        }
      }
    }
    const range = doc.createRange();
    range.selectNodeContents(labelEl);
    return range;
  }

  private finishEditing(entry: EdgeEntry): void {
    if (!entry.editing) return;
    entry.editing = false;
    if (this.editingEntry === entry) this.editingEntry = null;
    const labelEl = entry.labelEl;
    const text = labelEl?.textContent ?? "";
    labelEl?.classList.remove("is-editing");
    labelEl?.setAttribute("contenteditable", "false");
    this.onLabelChange?.(entry.edge.id, text, true);
    if (!text.trim()) {
      this.removeLabel(entry);
    } else {
      this.syncLabelPresentation(entry);
    }
  }

  private syncLabelPresentation(entry: EdgeEntry): void {
    if (!entry.labelWrapper) return;
    const color = resolveCanvasColor(entry.edge.color, DEFAULT_EDGE_COLOR);
    entry.labelWrapper.style.setProperty("--canvas-color", color);
    entry.labelWrapper.classList.toggle("is-themed", Boolean(entry.edge.color));
  }

  private removeLabel(entry: EdgeEntry): void {
    entry.editing = false;
    if (this.editingEntry === entry) this.editingEntry = null;
    entry.labelWrapper?.remove();
    entry.labelWrapper = null;
    entry.labelEl = null;
  }

  private removeEntry(entry: EdgeEntry): void {
    entry.editing = false;
    if (this.editingEntry === entry) this.editingEntry = null;
    entry.labelWrapper?.remove();
    entry.labelWrapper = null;
    entry.labelEl = null;
    entry.group.remove();
    entry.endGroup.remove();
  }
}
