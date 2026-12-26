/**
 * Boot-safe runtime entry (ADR-0150): pure workspace persistence controller
 * wrapper and activation. Imperative workspace classes, views, and DOM
 * factories stay behind the lazy `index.ts` entry.
 */
import type {
  PersistenceFlushOptions,
  PersistenceFlushOutcome,
  WorkspacePersistenceController,
} from "./persistence/PersistenceController";
import type { WorkspaceHydrationResult } from "./persistence/hydrate";
import type { WorkspaceSnapshotV5 } from "./persistence/schema";
import {
  createWorkspaceRuntimeController,
  type WorkspaceRuntimeController,
  type WorkspaceRuntimeControllerOptions,
  type WorkspaceRuntimeHydrateOptions,
} from "./lib/workspaceRuntime";

export type {
  WorkspaceRuntimeController,
  WorkspaceRuntimeControllerOptions,
  WorkspaceRuntimeHydrateOptions,
};

export interface WorkspaceRuntimeActivation {
  readonly id: "workspace";
  readonly name: "workspace";
  readonly controller: WorkspaceRuntimeController;
  readonly persistence: WorkspacePersistenceController;
  getSnapshot(): WorkspaceSnapshotV5;
  hydrate(
    raw: unknown,
    options?: WorkspaceRuntimeHydrateOptions,
  ): WorkspaceHydrationResult;
  setSnapshot(raw: unknown): boolean;
  markLayoutReady(): void;
  schedule(): void;
  flush(options?: PersistenceFlushOptions): Promise<PersistenceFlushOutcome>;
  subscribe(listener: (snapshot: WorkspaceSnapshotV5) => void): () => void;
  reset(): void;
  dispose(): void;
}

export interface WorkspaceRuntimeDescriptor {
  readonly id: "workspace";
  readonly name: "workspace";
  activate(
    options?: WorkspaceRuntimeControllerOptions,
  ): WorkspaceRuntimeActivation;
}

export function activateWorkspaceRuntime(
  options?: WorkspaceRuntimeControllerOptions,
): WorkspaceRuntimeActivation {
  const controller = createWorkspaceRuntimeController(options);
  return {
    id: "workspace",
    name: "workspace",
    controller,
    get persistence() {
      return controller.persistence;
    },
    getSnapshot: () => controller.getSnapshot(),
    hydrate: (raw, hydrateOptions) => controller.hydrate(raw, hydrateOptions),
    setSnapshot: (raw) => controller.setSnapshot(raw),
    markLayoutReady: () => controller.markLayoutReady(),
    schedule: () => controller.schedule(),
    flush: (flushOptions) => controller.flush(flushOptions),
    subscribe: (listener) => controller.subscribe(listener),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const workspaceRuntimeDescriptor: WorkspaceRuntimeDescriptor = Object.freeze({
  id: "workspace",
  name: "workspace",
  activate: activateWorkspaceRuntime,
});
