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
import {
  currentDrawingMountScope,
  markDrawingReadyStage,
} from "./lib/benchHook";
import {
  CANVAS_BG,
  isSceneDirty,
  makeEmptySceneJson,
  type SceneSnapshot,
} from "./lib/scene";
import type {
  DrawingViewMode,
  ExcalidrawAppStateStub,
  ExcalidrawElementStub,
  ExcalidrawSceneData,
} from "./types";

const EMPTY_SCENE: SceneSnapshot = Object.freeze({
  elements: [],
  appState: {},
  files: {},
});

export const SAVE_DEBOUNCE_MS = 400;

/** The hybrid save payload: raw-markdown mode writes text, canvas mode writes JSON. */
interface DrawingSavePayload {
  dataJson: string;
  rawMarkdown: string | null;
}

/**
 * Fingerprint domain for the revision check. Canvas-mode payloads carry the
 * scene JSON; raw-mode payloads carry the markdown text. Scene fingerprints
 * cover the elements that persist (deleted stubs filtered), the grid size,
 * and the binary files, independent of view-state fields the save path rebuilds
 * on every write.
 */
export function fingerprintDrawingPayload(payload: DrawingSavePayload): string {
  if (!payload.dataJson) return `raw:${payload.rawMarkdown ?? ""}`;
  try {
    const scene = JSON.parse(payload.dataJson) as Partial<ExcalidrawSceneData>;
    return stableDocumentFingerprint({
      elements: (scene.elements ?? []).filter((e) => !e.isDeleted),
      gridSize: scene.appState?.gridSize ?? null,
      files: scene.files ?? {},
    });
  } catch {
    return `json:${payload.dataJson}`;
  }
}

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

export interface DrawingDocumentApplied {
  readonly sceneData: SceneSnapshot;
  readonly rawMarkdown: string;
  readonly sceneEpoch: number;
}

export interface DrawingDocumentSessionOptions {
  readonly path: string;
  readonly leafId: string;
  readonly authority: DocumentAuthority;
  readonly endpoints:
    | Pick<EndpointTables, "queries" | "binaryBody" | "bytes">
    | undefined;
  readonly subscribeExternal?: (
    handler: (batch: FileChangeBatch) => void,
  ) => () => void;
  readonly onDocumentApplied: (applied: DrawingDocumentApplied) => void;
  readonly onRawMarkdownChange: (markdown: string) => void;
  readonly onViewModeChange: (mode: DrawingViewMode) => void;
  readonly onConflict: (hasConflict: boolean) => void;
  readonly onLoadError?: (error: unknown) => void;
  readonly onLoaded?: () => void;
}

/**
 * Imperative document session over the canonical `DocumentAuthority` lease:
 * load/autosave with CAS, external reload/conflict callbacks, raw-markdown
 * mode switching, and dispose-time flush.
 */
export class DrawingDocumentSession {
  private readonly options: DrawingDocumentSessionOptions;
  private readonly adapter: LeafAdapter<DrawingSavePayload>;
  private lease: DocumentLease | null = null;
  private externalHandle: { dispose(): void } | null = null;
  private viewMode: DrawingViewMode = "canvas";
  private rawMarkdown = "";
  private sceneData: SceneSnapshot = EMPTY_SCENE;
  private sceneEpoch = 0;
  private appliedOnce = false;
  private applying = false;
  private disposed = false;
  private loadSeq = 0;

  constructor(options: DrawingDocumentSessionOptions) {
    this.options = options;
    this.adapter = {
      serialize: () => this.serializePayload(),
      load: () => this.loadFromDisk(),
      persist: (doc, cas) => this.persistToDisk(doc, cas),
      fingerprint: (doc) => fingerprintDrawingPayload(doc),
      apply: (doc) => this.applyPayload(doc),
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

  getSceneData(): SceneSnapshot {
    return this.sceneData;
  }

  getViewMode(): DrawingViewMode {
    return this.viewMode;
  }

  getRawMarkdown(): string {
    return this.rawMarkdown;
  }

  getSceneEpoch(): number {
    return this.sceneEpoch;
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
          this.options.onLoadError?.(
            new Error("Drawing endpoints unavailable"),
          );
          return;
        }
        let lease: DocumentLease;
        try {
          lease = this.options.authority.acquire<DrawingSavePayload>(
            path,
            this.options.leafId,
            this.adapter,
            loaded,
            { debounceMs: SAVE_DEBOUNCE_MS },
          );
        } catch (error) {
          this.options.onLoadError?.(error);
          return;
        }
        if (this.disposed || seq !== this.loadSeq) {
          void lease.release();
          return;
        }
        this.lease = lease;
        this.options.onLoaded?.();
        this.applyPayload(loaded.doc);
      },
      (error) => {
        if (this.disposed || seq !== this.loadSeq) return;
        console.error("Failed to load drawing document", error);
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

  onSceneChange(
    elements: readonly ExcalidrawElementStub[],
    appState: Partial<ExcalidrawAppStateStub>,
    files?: Record<string, unknown>,
  ): void {
    const next: SceneSnapshot = {
      elements,
      appState,
      files: files || this.sceneData.files,
    };
    const dirty = isSceneDirty(this.sceneData, next);
    this.sceneData = next;
    if (dirty) this.mutated();
  }

  setRawMarkdown(newMarkdown: string): void {
    if (this.disposed) return;
    this.rawMarkdown = newMarkdown;
    this.options.onRawMarkdownChange(newMarkdown);
    this.mutated();
  }

  async toggleViewMode(): Promise<void> {
    if (this.disposed) return;
    const queries = this.options.endpoints?.queries;
    if (!queries) return;
    if (this.viewMode === "canvas") {
      try {
        const generated = await queries
          .serialize_drawing({
            data_json: this.buildSceneJson(),
            existing_markdown: this.rawMarkdown,
          })
          .then(expectSuccess);
        if (this.disposed) return;
        this.rawMarkdown = generated;
        this.viewMode = "raw";
        this.options.onRawMarkdownChange(generated);
        this.options.onViewModeChange("raw");
      } catch (err) {
        console.error("Failed to serialize drawing markdown:", err);
      }
      return;
    }
    try {
      const parsed = await queries
        .parse_drawing({ content: this.rawMarkdown })
        .then(expectSuccess);
      if (this.disposed) return;
      const scene = JSON.parse(parsed.data_json) as Partial<ExcalidrawSceneData>;
      this.sceneData = {
        elements: (scene.elements || []).filter((e) => !e.isDeleted),
        appState: scene.appState || {},
        files: scene.files || {},
      };
      this.sceneEpoch += 1;
      this.viewMode = "canvas";
      this.options.onViewModeChange("canvas");
      this.options.onDocumentApplied({
        sceneData: this.sceneData,
        rawMarkdown: this.rawMarkdown,
        sceneEpoch: this.sceneEpoch,
      });
    } catch (err) {
      console.error("Failed to parse drawing data from raw markdown:", err);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loadSeq += 1;
    this.releaseLease();
    this.externalHandle?.dispose();
    this.externalHandle = null;
  }

  private buildSceneJson(): string {
    const cleanElements = this.sceneData.elements.filter((e) => !e.isDeleted);
    return JSON.stringify({
      type: "excalidraw",
      version: 2,
      source: "basalt",
      elements: cleanElements,
      appState: {
        viewBackgroundColor: CANVAS_BG,
        gridSize: this.sceneData.appState.gridSize ?? 20,
      },
      files: this.sceneData.files,
    });
  }

  private serializePayload(): DrawingSavePayload {
    return {
      dataJson: this.viewMode === "raw" ? "" : this.buildSceneJson(),
      rawMarkdown: this.viewMode === "raw" ? this.rawMarkdown : null,
    };
  }

  private applyPayload(payload: DrawingSavePayload): boolean {
    if (this.disposed) return false;
    let scene: Partial<ExcalidrawSceneData>;
    try {
      scene = payload.dataJson
        ? (JSON.parse(payload.dataJson) as Partial<ExcalidrawSceneData>)
        : (JSON.parse(makeEmptySceneJson()) as Partial<ExcalidrawSceneData>);
    } catch {
      scene = EMPTY_SCENE;
    }
    this.sceneData = {
      elements: (scene.elements || []).filter((e) => !e.isDeleted),
      appState: { ...scene.appState, viewBackgroundColor: CANVAS_BG },
      files: scene.files || {},
    };
    this.rawMarkdown = payload.rawMarkdown ?? "";
    if (this.appliedOnce) {
      this.sceneEpoch += 1;
    }
    this.appliedOnce = true;
    this.applying = true;
    try {
      markDrawingReadyStage("ipcRead", currentDrawingMountScope());
      this.options.onRawMarkdownChange(this.rawMarkdown);
      this.options.onDocumentApplied({
        sceneData: this.sceneData,
        rawMarkdown: this.rawMarkdown,
        sceneEpoch: this.sceneEpoch,
      });
    } finally {
      this.applying = false;
    }
    return true;
  }

  private releaseLease(): void {
    const lease = this.lease;
    this.lease = null;
    if (lease) {
      void lease.release().catch((error) => {
        console.error("Failed to flush drawing document on release", error);
      });
    }
  }

  private async loadFromDisk(): Promise<{
    doc: DrawingSavePayload;
    rev: DocumentRev;
  }> {
    const endpoints = this.options.endpoints;
    if (!endpoints) {
      throw new Error("Drawing view requires injected endpoint tables");
    }
    const bundle = await endpoints.binaryBody
      .read_drawing_with_rev({ path: this.options.path })
      .then(expectSuccess);
    const payload = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bundle.body),
    ) as { data_json: string; raw_markdown: string | null };
    return {
      doc:
        this.viewMode === "raw"
          ? { dataJson: "", rawMarkdown: payload.raw_markdown ?? "" }
          : { dataJson: payload.data_json, rawMarkdown: null },
      rev: bundle.metadata.rev,
    };
  }

  private persistToDisk(
    doc: DrawingSavePayload,
    cas: LeafPersistCas,
  ): Promise<DocumentRev> {
    const endpoints = this.options.endpoints;
    if (!endpoints) {
      return Promise.reject(
        new Error("Drawing view requires injected endpoint tables"),
      );
    }
    return endpoints.bytes
      .save_drawing(
        {
          path: this.options.path,
          raw_markdown: doc.rawMarkdown,
          expected_rev: cas.expected,
          force: cas.force,
        },
        new TextEncoder().encode(doc.dataJson),
      )
      .then(expectSuccess);
  }
}
