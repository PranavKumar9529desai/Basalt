import { Emitter, type Event, type IDisposable } from "@workspace/utils";
import { EditorView } from "@codemirror/view";
import { invalidateBlockWidgetsForPaths } from "@workspace/editor";
/**
 * EditorControllerRegistry — per-pane editor controller lookup.
 *
 * Every mounted editor pane registers its controller under the pane id it
 * renders in. Commands, keybinding actions, and context derivation resolve
 * the ACTIVE editor at execution time by looking up the tabs store's
 * `activePaneId` here — a single authority, never a per-pane capture
 * (VS Code's IEditorService model: register once, resolve at execution).
 *
 * Keyed delete makes ownership safe: a pane unregisters only its own entry
 * on unmount, so closing one pane can never clear another's registration.
 */
import type { ChangeSet } from "@codemirror/state";
import type { EditorController } from "./controller";
import { AUTOSAVE_DEBOUNCE_MS } from "./saveManager";

type Listener = () => void;
type TimerHandle = number | NodeJS.Timeout;

export class EditorControllerRegistry {
  private controllers = new Map<string, EditorController>();
  private _onDidChange = new Emitter<void>();
  readonly onDidChange: Event<void> = this._onDidChange.event;
  private saveTimers = new Map<string, TimerHandle>();
  private inFlightSaves = new Map<string, Promise<void>>();

  register(leafId: string, controller: EditorController): IDisposable {
    this.controllers.set(leafId, controller);
    this.emit();
    return {
      dispose: () => this.unregister(leafId),
    };
  }

  unregister(leafId: string): void {
    this.controllers.delete(leafId);
    this.emit();
  }

  get(leafId: string): EditorController | undefined {
    return this.controllers.get(leafId);
  }

  has(leafId: string): boolean {
    return this.controllers.has(leafId);
  }

  /** Visit every registered controller (e.g. resolve the editor under a
   *  screen point at drop time). */
  forEach(fn: (controller: EditorController, leafId: string) => void): void {
    this.controllers.forEach((controller, leafId) => fn(controller, leafId));
  }

  /**
   * Controller displaying `path`: the focused one if any, else the first pane
   * holding it. Callers outside this module resolve a controller here instead of
   * re-walking the map with their own preference order.
   */
  findByPath(path: string): EditorController | undefined {
    let fallback: EditorController | undefined;
    for (const controller of this.controllers.values()) {
      if (controller.activeTab?.()?.path !== path) continue;
      if (controller.getView?.()?.hasFocus) return controller;
      fallback ??= controller;
    }
    return fallback;
  }

  reloadPath(path: string): void {
    this.controllers.forEach((controller) => {
      controller.reloadTabContent(path);
    });
  }


  /**
   * Forward document changes (tr.changes) to all sibling views displaying
   * or caching the same canonical path (ADR-016), and emit the path-only
   * buffer invalidation live embeds pull from. The change set is the existing
   * remote-sync payload; embedded content receives no document text.
   */
  broadcastChanges(path: string, changes: ChangeSet, excludeLeafId?: string): void {
    this.controllers.forEach((controller, leafId) => {
      if (leafId === excludeLeafId) return;
      controller.applyRemoteChanges?.(path, changes);
      controller.invalidateBufferPath?.(path);
    });
  }

  /**
   * Retrieve the live in-memory doc text across any registered pane for `path`.
   * Prevents cold mount stale disk reads when another pane has uncommitted edits.
   */
  getLatestDocText(path: string, excludeLeafId?: string): string | undefined {
    for (const [leafId, controller] of this.controllers.entries()) {
      if (leafId === excludeLeafId) continue;
      const text = controller.getLoadedDocTextForPath?.(path);
      if (text !== undefined) return text;
    }
    return undefined;
  }

  /**
   * True if any controller has unsaved edits for `path`.
   */
  isPathDirty(path: string): boolean {
    for (const controller of this.controllers.values()) {
      if (controller.isPathDirty?.(path)) return true;
    }
    return false;
  }

  /**
   * Coordinated single-flight autosave timer per canonical path (ADR-016).
   * Resets debounce on every keystroke across any pane viewing `path`.
   */
  scheduleSave(path: string, sourceLeafId?: string): void {
    clearTimeout(this.saveTimers.get(path));
    this.saveTimers.set(
      path,
      setTimeout(() => {
        this.saveTimers.delete(path);
        void this.savePath(path, sourceLeafId);
      }, AUTOSAVE_DEBOUNCE_MS),
    );
  }

  cancelScheduledSave(path: string): void {
    clearTimeout(this.saveTimers.get(path));
    this.saveTimers.delete(path);
  }

  /**
   * Re-key every pane's document cache for a rename/move.
   *
   * Must run BEFORE the repoint seam updates tabs and bumps `persistVersion`: prune
   * is driven by that bump and would otherwise see the old path as "no longer
   * open" and drop the document (losing undo, cursor and any pending edits)
   * before the editor ever learns about the new path.
   */
  rekeyPaths(moves: Array<{ from: string; to: string }>): void {
    for (const controller of this.controllers.values()) {
      for (const { from, to } of moves) controller.renameDoc?.(from, to);
    }
    for (const { from, to } of moves) this.rekeyPath(from, to);
  }

  /**
   * Move pending save bookkeeping when a document's path changes (rename or
   * move). Without this a debounced save keeps firing for the dead path while
   * the live path has no timer at all — the edit then waits for blur or close.
   *
   * The timer's callback captured the OLD path, so the entry cannot simply be
   * re-keyed: it is cancelled and re-armed under the new path.
   */
  rekeyPath(from: string, to: string): void {
    if (this.saveTimers.has(from)) {
      this.cancelScheduledSave(from);
      this.scheduleSave(to);
    }
    const inFlight = this.inFlightSaves.get(from);
    if (inFlight) {
      this.inFlightSaves.delete(from);
      this.inFlightSaves.set(to, inFlight);
    }
  }

  /**
   * Execute a single in-flight disk save for `path`. Coalesces simultaneous
   * requests and queues a follow-up save if edits arrive mid-flight.
   */
  savePath(path: string, sourceLeafId?: string): Promise<void> {
    this.cancelScheduledSave(path);
    const inFlight = this.inFlightSaves.get(path);
    if (inFlight) {
      return inFlight;
    }
    let targetController: EditorController | undefined;
    const docPathOf = (controller: EditorController) =>
      controller.getAppliedDocPath?.() ?? controller.activeTab?.()?.path;

    // 1. Prefer focused active view displaying this path
    for (const controller of this.controllers.values()) {
      if (docPathOf(controller) === path && controller.getView?.()?.hasFocus) {
        targetController = controller;
        break;
      }
    }

    // 2. Prefer source pane if it is actively displaying this path
    if (!targetController && sourceLeafId) {
      const source = this.controllers.get(sourceLeafId);
      if (source && docPathOf(source) === path) {
        targetController = source;
      }
    }

    // 3. Fall back to any active view displaying this path
    if (!targetController) {
      for (const controller of this.controllers.values()) {
        if (docPathOf(controller) === path) {
          targetController = controller;
          break;
        }
      }
    }

    // 4. Fall back to background cached doc
    if (!targetController) {
      for (const controller of this.controllers.values()) {
        if (controller.hasDocForPath?.(path)) {
          targetController = controller;
          break;
        }
      }
    }
    if (!targetController?.executeSave) {
      return Promise.resolve();
    }

    // Holder so the closure can recognise its own entry by identity without a
    // use-before-assign on the promise itself.
    const self: { promise?: Promise<void> } = {};
    const savePromise = (async () => {
      // Revision BEFORE the write: the retry below must fire only when edits
      // arrived while this save was in flight. "Still dirty" is not a retry
      // signal — a failed write leaves the document dirty, and retrying on that
      // alone spins forever (one IPC write attempt per microtask).
      const revision = targetController.getDocRevision?.(path) ?? 0;
      try {
        await targetController.executeSave(path);
      } finally {
        // Clear by PROMISE identity, not by the captured path: a rename can
        // re-key this entry while the write is in flight, and deleting the old
        // key would leave the new one holding a settled promise — every later
        // save of that document would then be a silent no-op.
        for (const [key, pending] of this.inFlightSaves) {
          if (pending === self.promise) this.inFlightSaves.delete(key);
        }
        // Resolve the document's CURRENT key: a rename may have re-keyed it
        // while this write was in flight, and retrying the old path would find
        // neither a revision nor a dirty flag — stranding the edits made since.
        const currentKey = targetController.resolveDocKey?.(path) ?? path;
        const currentRevision = targetController.getDocRevision?.(currentKey) ?? 0;
        if (currentRevision !== revision && this.isPathDirty(currentKey)) {
          void this.savePath(currentKey, sourceLeafId);
        }
      }
    })();

    self.promise = savePromise;
    this.inFlightSaves.set(path, savePromise);
    return savePromise;
  }

  /**
   * Flush EVERY dirty document held by any pane, then wait for the writes.
   * Used by the quit handshake: the webview is the only owner of unsaved edits
   * and the window is about to be destroyed.
   */
  async flushAllDirty(): Promise<string[]> {
    const controllers = [...this.controllers.values()];
    const paths = new Set<string>();
    for (const controller of controllers) {
      for (const path of controller.getDirtyDocPaths?.() ?? []) paths.add(path);
    }
    // Save directly: the panes just TOLD us these are dirty, so the
    // "is it dirty?" pre-check inside flushPathIfDirty is redundant here.
    // allSettled, mirroring WorkingCopyRegistry: one failed write does not
    // abandon the others, and the verdict (still-dirty + rejected paths)
    // is returned for the caller to honour — quit/vault-switch block on it.
    const pathList = [...paths];
    const results = await Promise.allSettled(
      pathList.map((path) => this.savePath(path)),
    );
    const failed = new Set<string>();
    results.forEach((result, index) => {
      if (result.status === "rejected") {
        const path = pathList[index];
        if (path) failed.add(path);
        console.error(
          "[EditorControllerRegistry] Failed to flush document:",
          path,
          result.reason,
        );
      }
    });
    for (const controller of controllers) {
      for (const path of controller.getDirtyDocPaths?.() ?? []) {
        failed.add(path);
      }
    }
    return [...failed];
  }

  /**
   * Save immediately if any pane is dirty for `path` (blur/unmount guard).
   */
  flushPathIfDirty(path: string, sourceLeafId?: string): Promise<void> {
    if (
      this.isPathDirty(path) ||
      this.saveTimers.has(path) ||
      this.inFlightSaves.has(path)
    ) {
      return this.savePath(path, sourceLeafId);
    }
    return Promise.resolve();
  }

  /**
   * Synchronize clean state across all controllers holding `path`.
   */
  notifySaved(path: string): void {
    this.controllers.forEach((controller) => {
      controller.markPathSaved?.(path);
    });
  }

  notifyDirty(path: string, excludeLeafId?: string): void {
    this.controllers.forEach((controller, leafId) => {
      if (leafId === excludeLeafId) return;
      // Only a lease holder can be settled clean again by the authority.
      if (!controller.hasLease(path)) return;
      controller.markPathDirty?.(path);
    });
  }

  /** Show a message on every pane's editor status line (the surface save
   * errors already use), so quit/vault-switch failures reach the user. */
  notifyStatus(message: string | null): void {
    this.controllers.forEach((controller) => {
      controller.io?.setStatus?.(message);
    });
  }

  clear(): void {
    for (const timer of this.saveTimers.values()) clearTimeout(timer);
    this.saveTimers.clear();
    this.inFlightSaves.clear();
    this.controllers.clear();
    this.emit();
  }

  subscribe(listener: Listener): () => void {
    const sub = this._onDidChange.event(listener);
    return () => sub.dispose();
  }

  private emit(): void {
    this._onDidChange.fire();
  }
}

const pendingBufferPaths = new WeakMap<EditorView, Set<string>>();
const pendingBufferFrames = new WeakSet<EditorView>();

/**
 * Run `callback` on the next frame, with a timer fallback: an occluded or
 * minimized window stops delivering animation frames, and the pull still has
 * to happen.
 */
function scheduleFrame(callback: () => void): void {
  let settled = false;
  let frame: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    if (settled) return;
    settled = true;
    if (frame !== undefined) cancelAnimationFrame(frame);
    if (timer !== undefined) clearTimeout(timer);
    callback();
  };
  if (typeof requestAnimationFrame === "function") {
    frame = requestAnimationFrame(run);
  }
  timer = setTimeout(run, 16);
}

/**
 * Coalesce one path-only buffer invalidation per frame for `view` and refresh
 * only the embeds displaying a changed path. No text crosses this seam:
 * widgets pull the canonical buffer through `getLatestDocText` when the
 * existing block-widget invalidation re-runs their request.
 */
export function scheduleBufferInvalidation(
  view: EditorView | null,
  path: string,
): void {
  if (!view) return;
  let paths = pendingBufferPaths.get(view);
  if (!paths) {
    paths = new Set();
    pendingBufferPaths.set(view, paths);
  }
  paths.add(path);
  if (pendingBufferFrames.has(view)) return;
  pendingBufferFrames.add(view);
  scheduleFrame(() => {
    pendingBufferFrames.delete(view);
    const pending = pendingBufferPaths.get(view);
    pendingBufferPaths.delete(view);
    if (!pending || pending.size === 0) return;
    flushBufferInvalidations(view, pending);
  });
}

function flushBufferInvalidations(
  view: EditorView,
  paths: Set<string>,
): void {
  // The leaf may have unmounted while the frame was pending.
  if (!view.dom.isConnected) return;
  const owners = new Map<EditorView, Set<string>>();
  for (const root of view.contentDOM.querySelectorAll<HTMLElement>(
    ".cm-note-embed[data-note-embed-target]",
  )) {
    const target = root.dataset.noteEmbedTarget;
    if (!target || !paths.has(target)) continue;
    // The nearest `.cm-editor` owns this embed: a nested embed lives in its
    // own nested EditorView, which is refreshed instead of the outer one.
    const editor = root.closest(".cm-editor");
    if (!(editor instanceof HTMLElement)) continue;
    const owner = EditorView.findFromDOM(editor);
    if (!owner) continue;
    let changed = owners.get(owner);
    if (!changed) owners.set(owner, (changed = new Set()));
    changed.add(target);
  }
  // Path-only: the kernel refreshes the widgets displaying these paths, not
  // every embed/query mounted in the owning view.
  for (const [owner, changed] of owners) {
    invalidateBlockWidgetsForPaths(owner, changed);
  }
}

let activeRegistry: EditorControllerRegistry | null = null;
let testRegistryOverride: EditorControllerRegistry | null = null;

export function installEditorControllerRegistry(
  registry: EditorControllerRegistry | null,
): void {
  activeRegistry = registry;
}

export function setEditorControllerRegistryForTest(
  registry: EditorControllerRegistry | null,
): void {
  testRegistryOverride = registry;
}

export function getEditorControllerRegistry(): EditorControllerRegistry | null {
  return testRegistryOverride ?? activeRegistry;
}
