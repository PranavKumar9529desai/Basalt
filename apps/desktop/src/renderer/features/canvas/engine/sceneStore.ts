// CanvasSceneStore — pure-TS spatial index, adjacency, dirty pipeline, and
// bounded history for the native Canvas engine.
import RBush from "rbush";
import type { CanvasDocument, CanvasEdge, CanvasNode, Side } from "../types";
import {
  bboxContains,
  edgeBBox,
  inferSide,
  nodeBBox,
  type BBox,
  type EdgeEnd,
  type Point,
} from "./geometry";

export interface DirtyIds { nodes: string[]; edges: string[]; }
export type SceneStoreListener = () => void;
export interface SceneStoreOptions { maxHistory?: number; coalesceMs?: number; now?: () => number; }
export interface BatchOptions { recordHistory?: boolean; overrideHistory?: boolean; }

const DEFAULT_MAX_HISTORY = 100;
const DEFAULT_COALESCE_MS = 250;
const DEFAULT_FROM_END: EdgeEnd = "none";
const DEFAULT_TO_END: EdgeEnd = "arrow";

interface IndexItem extends BBox { id: string; order: number; }

function isSide(value: unknown): value is Side {
  return value === "top" || value === "right" || value === "bottom" || value === "left";
}

function isEnd(value: unknown): value is EdgeEnd {
  return value === "none" || value === "arrow";
}

function isCanvasNode(value: unknown): value is CanvasNode {
  if (!value || typeof value !== "object") return false;
  const c = value as CanvasNode;
  const typeOk = c.type === "text" || c.type === "file" || c.type === "link" || c.type === "group";
  if (!typeOk || typeof c.id !== "string" || c.id.length === 0) return false;
  return [c.x, c.y, c.width, c.height].every((v) => Number.isFinite(v));
}

function isCanvasEdge(value: unknown): value is CanvasEdge {
  if (!value || typeof value !== "object") return false;
  const c = value as CanvasEdge;
  return typeof c.id === "string" && c.id.length > 0 &&
    typeof c.fromNode === "string" && typeof c.toNode === "string";
}

function normalizeEdge(edge: CanvasEdge, from: CanvasNode, to: CanvasNode): CanvasEdge {
  const fromBox = nodeBBox(from);
  const toBox = nodeBBox(to);
  const normalized: CanvasEdge = {
    id: edge.id,
    fromNode: edge.fromNode,
    fromSide: isSide(edge.fromSide) ? edge.fromSide : inferSide(fromBox, toBox),
    fromEnd: isEnd(edge.fromEnd) ? edge.fromEnd : DEFAULT_FROM_END,
    toNode: edge.toNode,
    toSide: isSide(edge.toSide) ? edge.toSide : inferSide(toBox, fromBox),
    toEnd: isEnd(edge.toEnd) ? edge.toEnd : DEFAULT_TO_END,
  };
  if (edge.color !== undefined) normalized.color = edge.color;
  if (edge.label !== undefined) normalized.label = edge.label;
  return normalized;
}

function serializeEdge(edge: CanvasEdge): CanvasEdge {
  const out: CanvasEdge = {
    id: edge.id, fromNode: edge.fromNode, fromSide: edge.fromSide,
    toNode: edge.toNode, toSide: edge.toSide,
  };
  if ((edge.fromEnd ?? DEFAULT_FROM_END) !== DEFAULT_FROM_END) out.fromEnd = edge.fromEnd;
  if ((edge.toEnd ?? DEFAULT_TO_END) !== DEFAULT_TO_END) out.toEnd = edge.toEnd;
  if (edge.color) out.color = edge.color;
  if (edge.label) out.label = edge.label;
  return out;
}

export class CanvasSceneStore {
  readonly nodes = new Map<string, CanvasNode>();
  readonly edges = new Map<string, CanvasEdge>();
  private readonly nodeIndex = new RBush<IndexItem>();
  private readonly edgeIndex = new RBush<IndexItem>();
  private readonly nodeItems = new Map<string, IndexItem>();
  private readonly edgeItems = new Map<string, IndexItem>();
  private readonly edgeFrom = new Map<string, Set<string>>();
  private readonly edgeTo = new Map<string, Set<string>>();
  private readonly moved = new Set<string>();
  private readonly dirty = new Set<string>();
  private readonly listeners = new Set<SceneStoreListener>();
  private nextNodeOrder = 0;
  private nextEdgeOrder = 0;
  private readonly maxHistory: number;
  private readonly coalesceMs: number;
  private readonly now: () => number;
  private history: CanvasDocument[] = [];
  private historyIndex = -1;
  private lastPushAt = Number.NEGATIVE_INFINITY;
  private lastPushCoalesced = false;
  private batchDepth = 0;
  constructor(options: SceneStoreOptions = {}) {
    this.maxHistory = Math.max(1, options.maxHistory ?? DEFAULT_MAX_HISTORY);
    this.coalesceMs = options.coalesceMs ?? DEFAULT_COALESCE_MS;
    this.now = options.now ?? Date.now;
  }
  get canUndo(): boolean { return this.historyIndex > 0; }
  get canRedo(): boolean { return this.historyIndex >= 0 && this.historyIndex < this.history.length - 1; }
  subscribe(listener: SceneStoreListener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  load(doc: CanvasDocument): void {
    this.populate(doc);
    this.history = [this.serialize()];
    this.historyIndex = 0;
    this.lastPushAt = Number.NEGATIVE_INFINITY;
    this.lastPushCoalesced = false;
    this.emit();
  }
  serialize(): CanvasDocument {
    return { nodes: Array.from(this.nodes.values(), (node) => ({ ...node })), edges: Array.from(this.edges.values(), serializeEdge) };
  }
  getNode(id: string): CanvasNode | undefined { return this.nodes.get(id); }
  getEdge(id: string): CanvasEdge | undefined { return this.edges.get(id); }
  getEdgesForNode(nodeId: string): CanvasEdge[] {
    const ids = new Set<string>();
    for (const id of this.edgeFrom.get(nodeId) ?? []) ids.add(id);
    for (const id of this.edgeTo.get(nodeId) ?? []) ids.add(id);
    return Array.from(ids, (id) => this.edges.get(id)).filter((edge): edge is CanvasEdge => Boolean(edge));
  }
  queryNodes(bbox: BBox): CanvasNode[] {
    const items = this.nodeIndex.search(bbox).sort((a, b) => a.order - b.order);
    return items.map((item) => this.nodes.get(item.id)).filter((node): node is CanvasNode => Boolean(node));
  }
  queryEdges(bbox: BBox): CanvasEdge[] {
    const items = this.edgeIndex.search(bbox).sort((a, b) => a.order - b.order);
    return items.map((item) => this.edges.get(item.id)).filter((edge): edge is CanvasEdge => Boolean(edge));
  }
  getContainingNodes(bbox: BBox): CanvasNode[] {
    return this.queryNodes(bbox).filter((node) => bboxContains(bbox, nodeBBox(node)));
  }
  hitTestNode(pt: Point, pad = 0): CanvasNode | null {
    const box = { minX: pt.x - pad, minY: pt.y - pad, maxX: pt.x + pad, maxY: pt.y + pad };
    const byZ = [...this.nodeIndex.search(box)].sort((a, b) => {
      const na = this.nodes.get(a.id), nb = this.nodes.get(b.id);
      if (!na || !nb) return 0;
      const ga = na.type === "group", gb = nb.type === "group";
      if (ga !== gb) return ga ? -1 : 1;
      if (ga) {
        const areaDiff = nb.width * nb.height - na.width * na.height;
        if (areaDiff !== 0) return areaDiff;
      }
      return a.order - b.order;
    });
    const top = byZ[byZ.length - 1];
    return top ? (this.nodes.get(top.id) ?? null) : null;
  }
  addNode(node: CanvasNode): void {
    if (!isCanvasNode(node)) return;
    const stored = { ...node };
    if (this.nodes.has(stored.id)) this.removeFromNodeIndex(stored.id);
    this.nodes.set(stored.id, stored);
    this.insertIntoNodeIndex(stored.id);
    this.dirty.add(stored.id);
    for (const edge of this.getEdgesForNode(stored.id)) this.moved.add(edge.id);
    this.finishMutation(false);
  }
  updateNode(id: string, patch: Partial<CanvasNode>): void {
    const current = this.nodes.get(id);
    if (!current) return;
    const geometryChanged =
      (patch.x !== undefined && patch.x !== current.x) ||
      (patch.y !== undefined && patch.y !== current.y) ||
      (patch.width !== undefined && patch.width !== current.width) ||
      (patch.height !== undefined && patch.height !== current.height);
    if (geometryChanged) this.removeFromNodeIndex(id);
    const next = { ...current, ...patch, id: current.id, type: current.type } as CanvasNode;
    Object.assign(current, next);
    if (geometryChanged) {
      this.insertIntoNodeIndex(id);
      for (const edge of this.getEdgesForNode(id)) this.moved.add(edge.id);
    }
    this.dirty.add(id);
    this.finishMutation(true);
  }
  removeNodes(ids: Iterable<string>): void {
    const unique = Array.from(new Set(ids));
    const incident = new Set<string>();
    for (const id of unique) {
      if (!this.nodes.has(id)) continue;
      for (const edge of this.getEdgesForNode(id)) incident.add(edge.id);
    }
    let changed = false;
    for (const edgeId of incident) if (this.removeEdgeInternal(edgeId)) changed = true;
    for (const id of unique) {
      if (!this.nodes.delete(id)) continue;
      this.deleteNodeIndex(id);
      this.moved.delete(id);
      this.dirty.delete(id);
      changed = true;
    }
    if (changed) this.finishMutation(false);
  }
  addEdge(edge: CanvasEdge): void {
    if (!isCanvasEdge(edge)) return;
    const from = this.nodes.get(edge.fromNode);
    const to = this.nodes.get(edge.toNode);
    if (!from || !to) return;
    if (this.edges.has(edge.id)) this.removeEdgeInternal(edge.id);
    const normalized = normalizeEdge(edge, from, to);
    this.edges.set(normalized.id, normalized);
    this.addEdgeAdjacency(normalized);
    this.insertIntoEdgeIndex(normalized.id);
    this.dirty.add(normalized.id);
    this.finishMutation(false);
  }
  updateEdge(id: string, patch: Partial<CanvasEdge>): void {
    const current = this.edges.get(id);
    if (!current) return;
    const fromNodeId = patch.fromNode ?? current.fromNode;
    const toNodeId = patch.toNode ?? current.toNode;
    const fromNode = this.nodes.get(fromNodeId);
    const toNode = this.nodes.get(toNodeId);
    if (!fromNode || !toNode) return;
    const merged: CanvasEdge = {
      ...current, ...patch, id: current.id, fromNode: fromNodeId, toNode: toNodeId,
      fromSide: patch.fromSide ?? current.fromSide, toSide: patch.toSide ?? current.toSide,
    };
    if (patch.fromNode && patch.fromNode !== current.fromNode && !patch.fromSide) delete merged.fromSide;
    if (patch.toNode && patch.toNode !== current.toNode && !patch.toSide) delete merged.toSide;
    const normalized = normalizeEdge(merged, fromNode, toNode);
    this.removeEdgeAdjacency(current);
    this.removeFromEdgeIndex(id);
    this.edges.set(id, normalized);
    this.addEdgeAdjacency(normalized);
    this.insertIntoEdgeIndex(id);
    this.dirty.add(id);
    this.finishMutation(true);
  }
  removeEdges(ids: Iterable<string>): void {
    let changed = false;
    for (const id of new Set(ids)) if (this.removeEdgeInternal(id)) changed = true;
    if (changed) this.finishMutation(false);
  }
  moveNodes(ids: Iterable<string>, dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    let changed = false;
    for (const id of new Set(ids)) {
      const node = this.nodes.get(id);
      if (!node) continue;
      node.x += dx;
      node.y += dy;
      this.moved.add(id);
      changed = true;
    }
    if (changed) this.finishMutation(true);
  }
  resizeNode(id: string, width: number, height: number): void {
    const node = this.nodes.get(id);
    if (!node || (node.width === width && node.height === height)) return;
    node.width = width;
    node.height = height;
    this.moved.add(id);
    this.finishMutation();
  }
  batch<T>(fn: () => T, opts: BatchOptions = {}): T {
    this.batchDepth += 1;
    let result: T;
    try { result = fn(); } finally { this.batchDepth -= 1; }
    if (this.batchDepth === 0) {
      if (opts.overrideHistory) this.writeOverrideHistory();
      else if (opts.recordHistory !== false) this.writeHistory(false);
      this.emit();
    }
    return result;
  }
  flushMoved(): DirtyIds {
    if (this.moved.size > 0) {
      for (const id of Array.from(this.moved)) {
        if (this.nodes.has(id)) for (const edge of this.getEdgesForNode(id)) this.moved.add(edge.id);
      }
      const movedNodes: string[] = [], movedEdges: string[] = [];
      for (const id of this.moved) {
        if (this.nodes.has(id)) {
          this.removeFromNodeIndex(id);
          movedNodes.push(id);
          this.dirty.add(id);
        } else if (this.edges.has(id)) {
          this.removeFromEdgeIndex(id);
          movedEdges.push(id);
          this.dirty.add(id);
        }
      }
      for (const id of movedNodes) this.insertIntoNodeIndex(id);
      for (const id of movedEdges) this.insertIntoEdgeIndex(id);
      this.moved.clear();
    }
    return this.dirtyIds();
  }
  clearDirty(ids?: Iterable<string>): void {
    if (!ids) { this.dirty.clear(); return; }
    for (const id of ids) this.dirty.delete(id);
  }
  pushHistory(): void { this.writeHistory(false, true); this.emit(); }
  overrideHistory(): void { this.writeOverrideHistory(); this.emit(); }
  undo(): boolean {
    if (!this.canUndo) return false;
    this.historyIndex -= 1;
    this.applySnapshot(this.history[this.historyIndex]!);
    return true;
  }
  redo(): boolean {
    if (!this.canRedo) return false;
    this.historyIndex += 1;
    this.applySnapshot(this.history[this.historyIndex]!);
    return true;
  }
  private populate(doc: CanvasDocument): void {
    for (const map of [this.nodes, this.edges, this.nodeItems, this.edgeItems, this.edgeFrom, this.edgeTo]) map.clear();
    for (const set of [this.moved, this.dirty]) set.clear();
    this.nodeIndex.clear();
    this.edgeIndex.clear();
    this.nextNodeOrder = 0;
    this.nextEdgeOrder = 0;
    for (const raw of Array.isArray(doc.nodes) ? doc.nodes : []) {
      if (isCanvasNode(raw)) this.nodes.set(raw.id, { ...raw });
    }
    const nodeItems: IndexItem[] = [];
    for (const node of this.nodes.values()) {
      const item: IndexItem = { id: node.id, order: this.nextNodeOrder++, ...nodeBBox(node) };
      this.nodeItems.set(node.id, item);
      nodeItems.push(item);
    }
    this.nodeIndex.load(nodeItems);
    for (const raw of Array.isArray(doc.edges) ? doc.edges : []) {
      if (!isCanvasEdge(raw)) continue;
      const from = this.nodes.get(raw.fromNode), to = this.nodes.get(raw.toNode);
      if (from && to) {
        const edge = normalizeEdge(raw, from, to);
        this.edges.set(edge.id, edge);
      }
    }
    const edgeItems: IndexItem[] = [];
    for (const edge of this.edges.values()) {
      this.addEdgeAdjacency(edge);
      const box = this.computeEdgeBBox(edge);
      if (!box) continue;
      const item: IndexItem = { id: edge.id, order: this.nextEdgeOrder++, ...box };
      this.edgeItems.set(edge.id, item);
      edgeItems.push(item);
    }
    this.edgeIndex.load(edgeItems);
  }
  private applySnapshot(doc: CanvasDocument): void {
    this.populate(doc);
    for (const id of this.nodes.keys()) this.dirty.add(id);
    for (const id of this.edges.keys()) this.dirty.add(id);
    this.lastPushAt = Number.NEGATIVE_INFINITY;
    this.lastPushCoalesced = false;
    this.emit();
  }
  private computeEdgeBBox(edge: CanvasEdge): BBox | null {
    const from = this.nodes.get(edge.fromNode), to = this.nodes.get(edge.toNode);
    if (!from || !to) return null;
    const fromBox = nodeBBox(from), toBox = nodeBBox(to);
    const fromSide = isSide(edge.fromSide) ? edge.fromSide : inferSide(fromBox, toBox);
    const toSide = isSide(edge.toSide) ? edge.toSide : inferSide(toBox, fromBox);
    return edgeBBox(fromBox, fromSide, toBox, toSide);
  }
  private removeFromNodeIndex(id: string): void {
    const item = this.nodeItems.get(id);
    if (item) this.nodeIndex.remove(item);
  }
  private insertIntoNodeIndex(id: string): void {
    const node = this.nodes.get(id);
    if (!node) return;
    let item = this.nodeItems.get(id);
    if (!item) {
      item = { id, order: this.nextNodeOrder++, minX: 0, minY: 0, maxX: 0, maxY: 0 };
      this.nodeItems.set(id, item);
    }
    Object.assign(item, nodeBBox(node));
    this.nodeIndex.insert(item);
  }
  private deleteNodeIndex(id: string): void {
    const item = this.nodeItems.get(id);
    if (!item) return;
    this.nodeIndex.remove(item);
    this.nodeItems.delete(id);
  }
  private removeFromEdgeIndex(id: string): void {
    const item = this.edgeItems.get(id);
    if (item) this.edgeIndex.remove(item);
  }
  private insertIntoEdgeIndex(id: string): void {
    const edge = this.edges.get(id);
    if (!edge) return;
    const box = this.computeEdgeBBox(edge);
    if (!box) return;
    let item = this.edgeItems.get(id);
    if (!item) {
      item = { id, order: this.nextEdgeOrder++, minX: 0, minY: 0, maxX: 0, maxY: 0 };
      this.edgeItems.set(id, item);
    }
    Object.assign(item, box);
    this.edgeIndex.insert(item);
  }
  private deleteEdgeIndex(id: string): void {
    const item = this.edgeItems.get(id);
    if (!item) return;
    this.edgeIndex.remove(item);
    this.edgeItems.delete(id);
  }
  private addEdgeAdjacency(edge: CanvasEdge): void {
    let outgoing = this.edgeFrom.get(edge.fromNode);
    if (!outgoing) this.edgeFrom.set(edge.fromNode, (outgoing = new Set()));
    outgoing.add(edge.id);
    let incoming = this.edgeTo.get(edge.toNode);
    if (!incoming) this.edgeTo.set(edge.toNode, (incoming = new Set()));
    incoming.add(edge.id);
  }
  private removeEdgeAdjacency(edge: CanvasEdge): void {
    const outgoing = this.edgeFrom.get(edge.fromNode);
    if (outgoing) {
      outgoing.delete(edge.id);
      if (outgoing.size === 0) this.edgeFrom.delete(edge.fromNode);
    }
    const incoming = this.edgeTo.get(edge.toNode);
    if (incoming) {
      incoming.delete(edge.id);
      if (incoming.size === 0) this.edgeTo.delete(edge.toNode);
    }
  }
  private removeEdgeInternal(id: string): boolean {
    const edge = this.edges.get(id);
    if (!edge) return false;
    this.edges.delete(id);
    this.removeEdgeAdjacency(edge);
    this.deleteEdgeIndex(id);
    this.moved.delete(id);
    this.dirty.delete(id);
    return true;
  }
  private dirtyIds(): DirtyIds {
    const result: DirtyIds = { nodes: [], edges: [] };
    for (const id of this.dirty) {
      if (this.nodes.has(id)) result.nodes.push(id);
      else if (this.edges.has(id)) result.edges.push(id);
    }
    return result;
  }
  private finishMutation(coalesce?: boolean): void {
    if (this.batchDepth > 0) return;
    if (coalesce !== undefined) this.writeHistory(coalesce);
    this.emit();
  }
  private writeHistory(coalesce: boolean, explicit = false): void {
    const snapshot = this.serialize();
    if (this.history.length === 0) {
      this.history = [snapshot];
      this.historyIndex = 0;
      this.lastPushAt = this.now();
      this.lastPushCoalesced = coalesce;
      return;
    }
    if (this.historyIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.historyIndex + 1);
    }
    const top = this.history[this.historyIndex]!;
    if (JSON.stringify(top) === JSON.stringify(snapshot)) {
      if (explicit) { this.lastPushAt = this.now(); this.lastPushCoalesced = false; }
      return;
    }
    const now = this.now();
    const atTip = this.historyIndex === this.history.length - 1;
    if (coalesce && atTip && this.lastPushCoalesced && now - this.lastPushAt <= this.coalesceMs) {
      this.history[this.historyIndex] = snapshot;
      this.lastPushAt = now;
      return;
    }
    this.history.push(snapshot);
    if (this.history.length > this.maxHistory) this.history.splice(0, this.history.length - this.maxHistory);
    this.historyIndex = this.history.length - 1;
    this.lastPushAt = now;
    this.lastPushCoalesced = coalesce;
  }
  private writeOverrideHistory(): void {
    const snapshot = this.serialize();
    if (this.history.length === 0) { this.history = [snapshot]; this.historyIndex = 0; }
    else this.history[this.historyIndex] = snapshot;
    this.lastPushAt = this.now();
    this.lastPushCoalesced = false;
  }
  private emit(): void { for (const listener of Array.from(this.listeners)) listener(); }
}
