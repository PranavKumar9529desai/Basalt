import {
  stableDocumentFingerprint,
  type DocumentAuthority,
  type DocumentLease,
  type DocumentLeaseState,
  type DocumentRev,
  type FileChangeBatch,
  type LeafAdapter,
  type LeafPersistCas,
  type VaultChangeBatchView,
} from "@workspace/app-api";
import { expectSuccess, type EndpointTables } from "@workspace/platform";
import { markCanvasStage, runCanvasSpan } from "./lib/benchHook";
import type { CanvasSceneStore } from "./engine/sceneStore";
import type { CanvasDocument } from "./types";

const SAVE_DEBOUNCE_MS = 500;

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

export function subscribeVaultExternalChanges(
  events:
    | {
        on?: (
          topic: "vault:external-changed",
          listener: (batch: VaultChangeBatchView) => void,
        ) => () => void;
      }
    | undefined,
  handler: (batch: FileChangeBatch) => void,
): () => void {
  if (!events || typeof events.on !== "function") return () => {};
  const off = events.on("vault:external-changed", (batch) => {
    handler(vaultExternalChangeToFileBatch(batch));
  });
  return typeof off === "function" ? off : () => {};
}

export interface CanvasDocumentSessionOptions {
  readonly path: string;
  readonly leafId: string;
  readonly authority: DocumentAuthority;
  readonly endpoints: Pick<EndpointTables, "binaryBody" | "bytes"> | undefined;
  readonly store: CanvasSceneStore;
  readonly subscribeExternal?: (
    handler: (batch: FileChangeBatch) => void,
  ) => () => void;
  readonly onDocumentApplied: (doc: CanvasDocument) => void;
  readonly onConflict: (hasConflict: boolean) => void;
  readonly onLoadError?: (error: unknown) => void;
}

export class CanvasDocumentSession {
  private readonly options: CanvasDocumentSessionOptions;
  private readonly adapter: LeafAdapter<CanvasDocument>;
  private lease: DocumentLease | null = null;
  private externalHandle: { dispose(): void } | null = null;
  private applying = false;
  private disposed = false;
  private loadSeq = 0;

  constructor(options: CanvasDocumentSessionOptions) {
    this.options = options;
    this.adapter = {
      serialize: () => options.store.serialize(),
      load: () => this.loadFromDisk(),
      persist: (doc, cas) => this.persistToDisk(doc, cas),
      fingerprint: (doc) => stableDocumentFingerprint(doc),
      apply: (doc, rev) => this.applyExternal(doc, rev),
      onConflict: (state) => {
        if (this.disposed) return;
        options.onConflict(state !== null);
      },
      onStateChange: (state: DocumentLeaseState) => {
        if (this.disposed) return;
        options.onConflict(state === "conflict" || state === "deleted");
      },
    };
    if (options.subscribeExternal) {
      this.externalHandle = options.authority.attachExternalSource(
        options.subscribeExternal,
      );
    }
  }

  get isApplying(): boolean {
    return this.applying;
  }

  load(): void {
    if (this.disposed) return;
    const seq = ++this.loadSeq;
    const path = this.options.path;
    if (!path) return;
    this.releaseLease();
    this.options.onConflict(false);
    void this.adapter.load().then(
      (loaded) => {
        if (this.disposed || seq !== this.loadSeq) return;
        if (!this.options.endpoints) {
          this.options.onLoadError?.(new Error("Canvas endpoints unavailable"));
          return;
        }
        const lease = this.options.authority.acquire<CanvasDocument>(
          path,
          this.options.leafId,
          this.adapter,
          loaded,
          { debounceMs: SAVE_DEBOUNCE_MS },
        );
        if (this.disposed || seq !== this.loadSeq) {
          void lease.release();
          return;
        }
        this.lease = lease;
        this.applyDocument(loaded.doc);
      },
      (error) => {
        if (this.disposed || seq !== this.loadSeq) return;
        this.options.onLoadError?.(error);
      },
    );
  }

  mutated(): void {
    if (this.disposed || this.applying || !this.lease) return;
    this.lease.mutated();
  }

  flush(): Promise<void> {
    return this.lease?.flush() ?? Promise.resolve();
  }

  resolveKeepMine(): Promise<void> {
    return this.lease?.resolveKeepMine() ?? Promise.resolve();
  }

  resolveReload(): Promise<void> {
    return this.lease?.resolveReload() ?? Promise.resolve();
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loadSeq += 1;
    this.releaseLease();
    this.externalHandle?.dispose();
    this.externalHandle = null;
  }

  private applyExternal(doc: CanvasDocument, _rev: DocumentRev): boolean {
    if (this.disposed) return false;
    this.applyDocument(doc);
    return true;
  }

  private applyDocument(doc: CanvasDocument): void {
    this.applying = true;
    try {
      this.options.onDocumentApplied(doc);
    } finally {
      this.applying = false;
    }
  }

  private releaseLease(): void {
    const lease = this.lease;
    this.lease = null;
    if (lease) {
      void lease.release().catch((error) => {
        console.error("Failed to flush canvas document on release", error);
      });
    }
  }

  private async loadFromDisk(): Promise<{
    doc: CanvasDocument;
    rev: DocumentRev;
  }> {
    const endpoints = this.options.endpoints;
    if (!endpoints) throw new Error("Canvas endpoints unavailable");
    const bundle = await endpoints.binaryBody
      .open_canvas_with_rev({ path: this.options.path })
      .then(expectSuccess);
    const content = new TextDecoder("utf-8", { fatal: true }).decode(
      bundle.body,
    );
    const doc = runCanvasSpan("JSON.parse", () =>
      JSON.parse(content) as CanvasDocument,
    );
    markCanvasStage("JSON.parse");
    return { doc, rev: bundle.metadata.rev };
  }

  private persistToDisk(
    doc: CanvasDocument,
    cas: LeafPersistCas,
  ): Promise<DocumentRev> {
    const endpoints = this.options.endpoints;
    if (!endpoints) {
      return Promise.reject(new Error("Canvas endpoints unavailable"));
    }
    return endpoints.bytes
      .save_canvas(
        {
          path: this.options.path,
          expected_rev: cas.expected,
          force: cas.force,
        },
        new TextEncoder().encode(JSON.stringify(doc)),
      )
      .then(expectSuccess);
  }
}
