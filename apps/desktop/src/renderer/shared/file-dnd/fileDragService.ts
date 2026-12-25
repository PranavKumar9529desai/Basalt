import { DisposableStore, Emitter } from "@workspace/utils/pure";
import type { DraggedFile, FlatTreeNode } from "../../features/vault";
import { dispatchFileDrop } from "./drop";
import { DRAG_THRESHOLD_PX, swallowClickAfterDrag } from "./state";

interface PendingPointer {
  readonly file: DraggedFile;
  readonly startX: number;
  readonly startY: number;
}

export interface FileDragServiceOptions {
  readonly target?: EventTarget | null;
  readonly thresholdPx?: number;
  readonly onDrop?: (
    file: DraggedFile,
    x: number,
    y: number,
  ) => void | Promise<unknown>;
}

/**
 * Host-owned imperative file-drag service (ADR-0149). Holds all pointer-drag
 * state inside one instance with disposable window listeners so vault
 * switches cancel in-flight drags and quit/dispose releases all listeners.
 */
export class FileDragService {
  private readonly target: EventTarget | null;
  private readonly thresholdPx: number;
  private readonly onDrop: (
    file: DraggedFile,
    x: number,
    y: number,
  ) => void | Promise<unknown>;
  private readonly emitter = new Emitter<void>();
  private sessionStore: DisposableStore | null = null;
  private draggedFile: DraggedFile | null = null;
  private pendingPointer: PendingPointer | null = null;
  private cursor: { x: number; y: number } | null = null;
  private disposed = false;

  constructor(options: FileDragServiceOptions = {}) {
    this.target =
      options.target !== undefined
        ? options.target
        : typeof window !== "undefined"
          ? window
          : null;
    this.thresholdPx = options.thresholdPx ?? DRAG_THRESHOLD_PX;
    this.onDrop = options.onDrop ?? dispatchFileDrop;
  }

  isDragging(): boolean {
    return this.draggedFile !== null;
  }

  getDraggedFile(): DraggedFile | null {
    return this.draggedFile;
  }

  getCursor(): { x: number; y: number } | null {
    return this.cursor;
  }

  subscribe(listener: () => void): () => void {
    const sub = this.emitter.event(listener);
    return () => sub.dispose();
  }

  startPointerSession(
    node: FlatTreeNode,
    startX: number,
    startY: number,
    button = 0,
  ): void {
    if (this.disposed || !this.target || button !== 0) return;
    if (this.draggedFile || this.pendingPointer) return;
    if (this.sessionStore) {
      this.cancel();
      return;
    }

    const file: DraggedFile = { path: node.path, name: node.name };
    this.pendingPointer = { file, startX, startY };
    const thresholdSq = this.thresholdPx * this.thresholdPx;
    const store = new DisposableStore();
    this.sessionStore = store;

    store.addEventListener(this.target, "pointermove", (raw) => {
      const e = raw as PointerEvent;
      if (!this.pendingPointer) return;
      if (!this.draggedFile) {
        const dx = e.clientX - this.pendingPointer.startX;
        const dy = e.clientY - this.pendingPointer.startY;
        if (dx * dx + dy * dy < thresholdSq) return;
        this.draggedFile = this.pendingPointer.file;
      }
      this.cursor = { x: e.clientX, y: e.clientY };
      this.emitter.fire();
    });

    store.addEventListener(this.target, "pointerup", (raw) => {
      const e = raw as PointerEvent;
      if (!this.pendingPointer) return;
      const activeFile = this.draggedFile;
      if (activeFile) {
        this.cursor = { x: e.clientX, y: e.clientY };
        this.emitter.fire();
        void this.onDrop(activeFile, e.clientX, e.clientY);
        this.target?.addEventListener(
          "click",
          swallowClickAfterDrag as EventListener,
          { capture: true, once: true },
        );
      }
      this.cancel();
    });

    store.addEventListener(this.target, "pointercancel", () => {
      if (this.pendingPointer) this.cancel();
    });
    store.addEventListener(this.target, "blur", () => {
      if (this.pendingPointer) this.cancel();
    });
    store.addEventListener(this.target, "keydown", (raw) => {
      const e = raw as KeyboardEvent;
      if (e.key === "Escape" && this.pendingPointer) this.cancel();
    });
    store.addEventListener(this.target, "selectstart", (e) => {
      if (this.draggedFile) e.preventDefault();
    });
  }

  /** Cancel any in-flight drag session and detach its window listeners. */
  cancel(): void {
    const store = this.sessionStore;
    this.sessionStore = null;
    store?.dispose();
    const hadState =
      this.pendingPointer !== null ||
      this.draggedFile !== null ||
      this.cursor !== null;
    this.pendingPointer = null;
    this.draggedFile = null;
    this.cursor = null;
    if (hadState && !this.disposed) {
      this.emitter.fire();
    }
  }

  /** Reset drag state across a vault switch. */
  reset(): void {
    this.cancel();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancel();
    this.emitter.dispose();
  }
}

export function createFileDragService(
  options?: FileDragServiceOptions,
): FileDragService {
  return new FileDragService(options);
}
