import type { ChangeSet } from "@codemirror/state";
import type { EditorController } from "./controller";
import { EditorControllerRegistry } from "./registry";

export class EditorRuntimeController {
  private readonly registry = new EditorControllerRegistry();
  private readonly subscriptions = new Set<() => void>();
  private disposed = false;

  private get active(): EditorControllerRegistry | null {
    return this.disposed ? null : this.registry;
  }

  register(leafId: string, controller: EditorController) {
    const registry = this.active;
    if (!registry) return { dispose: () => {} };
    return registry.register(leafId, controller);
  }

  unregister(leafId: string): void {
    this.active?.unregister(leafId);
  }

  get(leafId: string): EditorController | undefined {
    return this.active?.get(leafId);
  }

  has(leafId: string): boolean {
    return this.active?.has(leafId) ?? false;
  }

  forEach(fn: (controller: EditorController, leafId: string) => void): void {
    this.active?.forEach(fn);
  }

  findByPath(path: string): EditorController | undefined {
    return this.active?.findByPath(path);
  }

  reloadPath(path: string): void {
    this.active?.reloadPath(path);
  }

  broadcastChanges(
    path: string,
    changes: ChangeSet,
    excludeLeafId?: string,
  ): void {
    this.active?.broadcastChanges(path, changes, excludeLeafId);
  }

  getLatestDocText(path: string, excludeLeafId?: string): string | undefined {
    return this.active?.getLatestDocText(path, excludeLeafId);
  }

  rekeyPaths(moves: Array<{ from: string; to: string }>): void {
    this.active?.rekeyPaths(moves);
  }

  notifyStatus(message: string | null): void {
    this.active?.notifyStatus(message);
  }

  clear(): void {
    this.active?.clear();
  }

  subscribe(listener: () => void): () => void {
    if (this.disposed) return () => {};
    const unsubscribe = this.registry.subscribe(listener);
    this.subscriptions.add(unsubscribe);
    return () => {
      this.subscriptions.delete(unsubscribe);
      unsubscribe();
    };
  }

  reset(): void {
    if (this.disposed) return;
    this.registry.clear();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const unsubscribe of this.subscriptions) unsubscribe();
    this.subscriptions.clear();
    this.registry.clear();
  }
}

export function createEditorRuntimeController(): EditorRuntimeController {
  return new EditorRuntimeController();
}
