import { Emitter, type Event, type IDisposable } from "@workspace/utils";
/**
 * EditorControllerRegistry — per-pane editor controller lookup and broadcast.
 *
 * Every mounted editor pane registers its controller under the pane id it
 * renders in. Commands, keybinding actions, and context derivation resolve
 * the ACTIVE editor at execution time by looking up the tabs store's
 * `activePaneId` here — a single authority, never a per-pane capture
 * (VS Code's IEditorService model: register once, resolve at execution).
 *
 * Save timers, single-flight CAS writes, dirty state, and flush barriers live
 * solely on `DocumentAuthority`; this registry never owns document state.
 */
import type { ChangeSet } from "@codemirror/state";
import type { EditorController } from "./controller";

type Listener = () => void;

export class EditorControllerRegistry {
  private controllers = new Map<string, EditorController>();
  private _onDidChange = new Emitter<void>();
  readonly onDidChange: Event<void> = this._onDidChange.event;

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
   * buffer invalidation live embeds pull from.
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
   * Re-key every pane's document cache for a rename/move.
   *
   * Must run BEFORE the repoint seam updates tabs and bumps `persistVersion`: prune
   * is driven by that bump and would otherwise see the old path as "no longer
   * open" and drop the document before the editor learns about the new path.
   */
  rekeyPaths(moves: Array<{ from: string; to: string }>): void {
    for (const controller of this.controllers.values()) {
      for (const { from, to } of moves) controller.renameDoc?.(from, to);
    }
  }

  /** Show a message on every pane's editor status line (the surface save
   * errors already use), so quit/vault-switch failures reach the user. */
  notifyStatus(message: string | null): void {
    this.controllers.forEach((controller) => {
      controller.io?.setStatus?.(message);
    });
  }

  clear(): void {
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
