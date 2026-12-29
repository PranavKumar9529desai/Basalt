/**
 * Native kanban document lease over the canonical DocumentAuthority
 * (ADR-0140 decision 44, ADR-0151). Owns load-with-rev, CAS save, debounced
 * autosave, conflict state and external-change fan-out without React.
 */
import type {
  DocumentAuthority,
  DocumentLease,
  FileChangeBatch,
  LeafAdapter,
  VaultChangeBatchView,
} from "@workspace/app-api";
import { stableDocumentFingerprint } from "@workspace/app-api";
import {
  expectSuccess,
  type EndpointTables,
} from "@workspace/platform";
import { signal, type Signal } from "@workspace/utils/pure";
import type { KanbanBoard } from "../types";

const SAVE_DEBOUNCE_MS = 450;

export type KanbanEndpointTables = Pick<EndpointTables, "binaryBody" | "bytes">;

export interface KanbanDocumentOptions {
  readonly path: string;
  readonly leafId: string;
  readonly endpoints: KanbanEndpointTables;
  readonly authority: DocumentAuthority;
  readonly subscribeExternal?: (
    handler: (batch: FileChangeBatch) => void,
  ) => () => void;
  readonly debounceMs?: number;
}

export interface KanbanDocumentSnapshot {
  readonly board: KanbanBoard | null;
  readonly isLoaded: boolean;
  readonly hasConflict: boolean;
}

/** Convert the shell external vault batch into the FileChangeBatch shape. */
export function vaultExternalChangeToFileBatch(
  batch: VaultChangeBatchView,
): FileChangeBatch {
  return {
    paths: new Set(batch.paths),
    changes: batch.changes.map((change) => ({
      path: change.path,
      oldPath: change.oldPath ?? undefined,
      kind:
        change.kind === "removed"
          ? "deleted"
          : change.kind === "metadata"
            ? "modified"
            : change.kind,
      needsTreeRefresh:
        change.structural || batch.needsTreeRefresh || batch.truncated,
    })),
    needsTreeRefresh: batch.needsTreeRefresh || batch.truncated,
    truncated: batch.truncated,
  };
}

/**
 * One leaf's live kanban document: load, mutate, debounce/CAS save, conflict
 * resolution and external-change notifications through DocumentAuthority.
 */
export class KanbanDocumentController {
  readonly board: Signal<KanbanBoard | null> = signal<KanbanBoard | null>(
    null,
  );
  readonly isLoaded: Signal<boolean> = signal<boolean>(false);
  readonly hasConflict: Signal<boolean> = signal<boolean>(false);

  private path: string;
  private leafId: string;
  private readonly endpoints: KanbanEndpointTables;
  private readonly authority: DocumentAuthority;
  private readonly debounceMs: number;
  private readonly externalHandle: { dispose(): void } | null;
  private lease: DocumentLease | null = null;
  private loadSeq = 0;
  private disposed = false;

  constructor(options: KanbanDocumentOptions) {
    this.path = options.path;
    this.leafId = options.leafId;
    this.endpoints = options.endpoints;
    this.authority = options.authority;
    this.debounceMs = options.debounceMs ?? SAVE_DEBOUNCE_MS;
    this.externalHandle = options.subscribeExternal
      ? this.authority.attachExternalSource(options.subscribeExternal)
      : null;
  }

  snapshot(): KanbanDocumentSnapshot {
    return {
      board: this.board.get(),
      isLoaded: this.isLoaded.get(),
      hasConflict: this.hasConflict.get(),
    };
  }

  /** Load the current path and acquire its lease. */
  load(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const seq = ++this.loadSeq;
    const path = this.path;
    const leafId = this.leafId;
    this.releaseLease();
    this.board.set(null);
    this.hasConflict.set(false);
    this.isLoaded.set(false);
    if (!path) {
      this.isLoaded.set(true);
      return Promise.resolve();
    }

    let active = true;
    const adapter: LeafAdapter<KanbanBoard | null> = {
      serialize: () => this.board.get(),
      load: async () => {
        const bundle = await this.endpoints.binaryBody
          .read_kanban_with_rev({ path })
          .then(expectSuccess);
        const board = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(bundle.body),
        ) as KanbanBoard;
        return {
          doc: (board ?? null) as KanbanBoard | null,
          rev: bundle.metadata.rev,
        };
      },
      persist: async (doc, cas) => {
        if (!doc) return cas.expected;
        const rev = await this.endpoints.bytes
          .save_kanban(
            {
              path,
              expected_rev: cas.expected,
              force: cas.force,
            },
            new TextEncoder().encode(JSON.stringify(doc)),
          )
          .then(expectSuccess);
        return typeof rev === "string" || rev === null ? rev : cas.expected;
      },
      fingerprint: (doc) => stableDocumentFingerprint(doc),
      apply: (doc) => {
        if (this.disposed || seq !== this.loadSeq) return false;
        this.board.set(doc);
        this.isLoaded.set(true);
        this.hasConflict.set(false);
        return true;
      },
      onConflict: (state) => {
        if (this.disposed || seq !== this.loadSeq) return;
        this.hasConflict.set(state !== null);
      },
      onStateChange: (state) => {
        if (this.disposed || seq !== this.loadSeq) return;
        this.hasConflict.set(state === "conflict" || state === "deleted");
      },
    };

    return adapter.load().then(
      (loaded) => {
        if (this.disposed || seq !== this.loadSeq) return;
        const lease = this.authority.acquire<KanbanBoard | null>(
          path,
          leafId,
          adapter,
          loaded,
          { debounceMs: this.debounceMs },
        );
        if (this.disposed || seq !== this.loadSeq) {
          void lease.release();
          return;
        }
        this.lease = lease;
        this.board.set(loaded.doc);
        this.isLoaded.set(true);
        this.hasConflict.set(false);
      },
      (error) => {
        if (!active || this.disposed || seq !== this.loadSeq) return;
        console.error("Failed to load kanban board", error);
        this.board.set(null);
        this.isLoaded.set(true);
        this.hasConflict.set(false);
      },
    ).finally(() => {
      active = false;
    });
  }

  /** Switch leaf path (and optionally leaf id), releasing the old lease. */
  setPath(path: string, leafId = this.leafId): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.path = path;
    this.leafId = leafId;
    return this.load();
  }

  mutate(updater: (board: KanbanBoard) => KanbanBoard): void {
    if (this.disposed) return;
    const prev = this.board.get();
    if (!prev) return;
    const next = updater(prev);
    if (next === prev) return;
    this.board.set(next);
    this.lease?.mutated();
  }

  saveNow(): Promise<void> {
    return this.lease?.flush() ?? Promise.resolve();
  }

  resolveConflictKeepMine(): Promise<void> {
    return this.lease?.resolveKeepMine() ?? Promise.resolve();
  }

  resolveConflictReload(): Promise<void> {
    return this.lease?.resolveReload() ?? Promise.resolve();
  }

  private releaseLease(): void {
    const lease = this.lease;
    this.lease = null;
    if (lease) {
      void lease.release().catch((error) => {
        console.error("Failed to release kanban lease", error);
      });
    }
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loadSeq += 1;
    this.releaseLease();
    this.externalHandle?.dispose();
    this.board.set(null);
    this.isLoaded.set(false);
    this.hasConflict.set(false);
  }
}
