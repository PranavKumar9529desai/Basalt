import { DisposableStore } from "@workspace/utils";
import {
  invoke,
  listen,
  type VaultChangeBatch,
  type VaultChangeKind,
} from "@workspace/platform";
import type {
  AppEventHandler,
  BatchedFileChangeEvent,
  EventPayloadMap,
  EventTopic,
  VaultChangeBatchView,
} from "./types";
import type {
  BootStageEvent,
  FileChangeEvent,
  IndexingCompletePayload,
  IndexingProgressPayload,
} from "../../features/vault/types";
import {
  refreshVaultTree,
  useIndexingStore,
  useVaultTreeStore,
} from "../../features/vault";
import { useVaultTagsStore } from "../../features/tags";
import { useBacklinksStore } from "../../features/backlinks";
import { useOutgoingLinksStore } from "../../features/outgoing-links";
import { refreshAssets, useAssetsStore } from "../../features/assets";
import { useBasesVaultStore } from "../../features/bases";
import { normalizePath } from "@workspace/ui";
import { flushBeforeQuit } from "../actions/quitFlush";

/** Absolute host revision used by the focus pull path (dropped-event recovery). */
interface VaultRevisionSnapshot {
  generation: number;
  revision: number;
}

export class AppEventBridge {
  private static instance: AppEventBridge | null = null;

  private activeVaultPath: string | null = null;
  private initialized = false;

  private subscribers = new Map<EventTopic, Set<(payload: unknown) => void>>();
  private disposables = new DisposableStore();

  // 16ms micro-batch buffer for external file watcher events
  private pendingFileChanges = new Map<string, FileChangeEvent>();
  private pendingNeedsLinkRefresh = false;
  private pendingNeedsAssetsRefresh = false;
  private pendingTruncated = false;
  private timerId: number | null = null;

  // Host batch identity. A generation move means every derived store restarts;
  // a revision gap found on focus means at least one batch was dropped.
  private lastGeneration: number | null = null;
  private lastRevision: number | null = null;

  static getInstance(): AppEventBridge {
    if (!AppEventBridge.instance) {
      AppEventBridge.instance = new AppEventBridge();
    }
    return AppEventBridge.instance;
  }

  /**
   * Initializes the root host listeners once at app boot.
   */
  async init(vaultPath: string | null): Promise<void> {
    if (this.initialized) {
      this.setSession(vaultPath);
      return;
    }
    this.initialized = true;
    this.setSession(vaultPath);

    // 1. Single Instance Focus Relay
    this.disposables.add(
      listen<void>("app://instance-focus", () => {
        this.emit("app:focus", undefined);
      }),
    );

    // 2. Boot Stage Readiness — a new generation starts every store over.
    this.disposables.add(
      listen<BootStageEvent>("vault::stage", (payload) => {
        this.resetVaultStores();
        this.lastGeneration = payload.generation;
        this.lastRevision = null;
        this.emit("vault:stage", payload);
      }),
    );

    // 2b. Quit handshake: Rust prevented the window close and asks the
    //     webview to persist its unsaved documents first (see quitFlush.ts).
    this.disposables.add(
      listen<void>("app://request-close", () => {
        void flushBeforeQuit();
      }),
    );

    // 3. The single vault-change ingress. The batch is fanned out to the
    //    owner stores before any surface-level event is emitted; app-origin
    //    writes stay distinct from external disk changes.
    this.disposables.add(
      listen<VaultChangeBatch>("vault://batch-file-changed", (payload) => {
        this.handleVaultBatch(payload);
      }),
    );

    // 4. Indexing Progress Sinks
    this.disposables.add(
      listen<IndexingProgressPayload>(
        "vault://indexing-progress",
        (payload) => {
          useIndexingStore.getState().setProgress(payload);
          this.emit("vault:indexing-progress", payload);
        },
      ),
    );

    this.disposables.add(
      listen<IndexingCompletePayload>(
        "vault://indexing-complete",
        (payload) => {
          useIndexingStore.getState().setComplete(payload);
          // The initial projection is now queryable: every owner re-derives once.
          void useVaultTagsStore.getState().load();
          useBacklinksStore.getState().invalidateAll();
          useOutgoingLinksStore.getState().invalidateAll();
          void refreshVaultTree();
          void refreshAssets();
          this.emit("vault:indexing-complete", payload);
        },
      ),
    );

    // 5. Focus/visibility pull: one listener for every store. Events are
    //    droppable, so compare the host revision and re-derive only on a gap.
    this.disposables.add(
      this.subscribe("app:focus", () => {
        void this.pullVaultRevision();
      }),
    );
    if (typeof document !== "undefined") {
      const onVisibilityChange = () => {
        if (document.visibilityState === "visible") {
          void this.pullVaultRevision();
        }
      };
      document.addEventListener("visibilitychange", onVisibilityChange);
      this.disposables.add(() =>
        document.removeEventListener("visibilitychange", onVisibilityChange),
      );
      const onFocus = () => {
        void this.pullVaultRevision();
      };
      window.addEventListener("focus", onFocus);
      this.disposables.add(() => window.removeEventListener("focus", onFocus));
    }
  }

  /** Vault the session is currently bound to; null before boot resolves. */
  get sessionVaultPath(): string | null {
    return this.activeVaultPath;
  }

  setSession(vaultPath: string | null): void {
    this.activeVaultPath = vaultPath;
    this.clearPendingFileChanges();
  }

  /**
   * Synchronous, zero-leak in-memory subscription.
   */
  subscribe<T extends EventTopic>(
    topic: T,
    handler: AppEventHandler<T>,
  ): () => void {
    let set = this.subscribers.get(topic);
    if (!set) {
      set = new Set();
      this.subscribers.set(topic, set);
    }
    const rawHandler = handler as (payload: unknown) => void;
    set.add(rawHandler);

    return () => {
      set?.delete(rawHandler);
    };
  }

  /**
   * Dispatches an event directly to in-memory subscribers.
   */
  emit<T extends EventTopic>(topic: T, payload: EventPayloadMap[T]): void {
    const set = this.subscribers.get(topic);
    if (!set || set.size === 0) return;
    for (const handler of set) {
      try {
        handler(payload);
      } catch (err) {
        console.error(`[AppEventBridge] handler error on ${topic}:`, err);
      }
    }
  }

  queueFileChange(change: FileChangeEvent): void {
    const normPath = normalizePath(change.path);
    let canonicalPath = normPath;

    const isAbsolute =
      change.path.startsWith("/") ||
      change.path.startsWith("\\") ||
      /^[A-Za-z]:[\\/]/.test(change.path);

    if (this.activeVaultPath && isAbsolute) {
      const normVault = normalizePath(this.activeVaultPath);
      if (!normPath.startsWith(normVault)) {
        // Drop events belonging to a different vault
        return;
      }
      if (
        normPath.length > normVault.length &&
        normPath[normVault.length] !== "/"
      ) {
        return;
      }
      // Strip vault root to ensure relative canonical path
      canonicalPath = normPath.slice(normVault.length).replace(/^\/+/, "");
    }

    const normalizedChange: FileChangeEvent = {
      ...change,
      path: canonicalPath,
    };

    const existing = this.pendingFileChanges.get(canonicalPath);
    if (existing) {
      // Coalescing state machine
      if (existing.kind === "created" && normalizedChange.kind === "deleted") {
        this.pendingFileChanges.delete(canonicalPath);
      } else if (
        existing.kind === "created" &&
        normalizedChange.kind === "modified"
      ) {
        this.pendingFileChanges.set(canonicalPath, {
          ...normalizedChange,
          kind: "created",
          needsTreeRefresh:
            existing.needsTreeRefresh || normalizedChange.needsTreeRefresh,
        });
      } else {
        this.pendingFileChanges.set(canonicalPath, {
          ...normalizedChange,
          needsTreeRefresh:
            existing.needsTreeRefresh || normalizedChange.needsTreeRefresh,
        });
      }
    } else {
      this.pendingFileChanges.set(canonicalPath, normalizedChange);
    }

    this.scheduleFlush();
  }

  flushFileChanges(): void {
    this.timerId = null;
    if (this.pendingFileChanges.size === 0) {
      this.resetPendingFlags();
      return;
    }

    const changes = Array.from(this.pendingFileChanges.values());
    this.pendingFileChanges.clear();

    const paths = new Set<string>();
    let needsTreeRefresh = false;

    for (const c of changes) {
      paths.add(c.path);
      if (c.needsTreeRefresh) needsTreeRefresh = true;
    }

    const batch: BatchedFileChangeEvent = {
      changes,
      paths,
      needsTreeRefresh,
      needsLinkRefresh: this.pendingNeedsLinkRefresh,
      needsAssetsRefresh: this.pendingNeedsAssetsRefresh,
      truncated: this.pendingTruncated,
    };
    this.resetPendingFlags();

    useBasesVaultStore.getState().vaultChanged();
    this.emit("vault:files-changed", batch);
  }

  destroy(): void {
    this.disposables.dispose();
    this.subscribers.clear();
    this.clearPendingFileChanges();
    this.lastGeneration = null;
    this.lastRevision = null;
    this.initialized = false;
  }

  /**
   * Builds the renderer view model, resets on a generation move, and fans the
   * batch out to every owner store before any UI topic is emitted.
   */
  private handleVaultBatch(payload: VaultChangeBatch): void {
    const batch: VaultChangeBatchView = {
      ...payload,
      paths: new Set(payload.changes.map((change) => change.path)),
    };

    // Generation is monotonic: a late batch from the vault we just left is
    // dropped, while a newer batch (stage event missed) starts the stores over.
    if (
      this.lastGeneration !== null &&
      batch.generation !== this.lastGeneration
    ) {
      if (batch.generation < this.lastGeneration) return;
      this.resetVaultStores();
      this.lastRevision = null;
    }
    this.lastGeneration = batch.generation;
    this.lastRevision = Math.max(this.lastRevision ?? 0, batch.revision);

    this.applyVaultChanges(batch);
    useBasesVaultStore.getState().vaultChanged();

    if (batch.origin === "app") {
      this.emit("vault:notes-changed", batch);
      return;
    }

    this.pendingNeedsLinkRefresh ||= batch.needsLinkRefresh || batch.truncated;
    this.pendingNeedsAssetsRefresh ||=
      batch.needsAssetsRefresh || batch.truncated;
    this.pendingTruncated ||= batch.truncated;
    const paths = batch.changes.filter((change) => change.path.length > 0);
    if (paths.length === 0) {
      // Nothing for the coalesced sink to emit; the store fan-out already ran.
      this.resetPendingFlags();
      return;
    }
    for (const change of paths) {
      this.queueFileChange({
        path: change.path,
        oldPath: change.oldPath ?? undefined,
        kind: toFileChangeKind(change.kind),
        needsTreeRefresh:
          change.structural || batch.needsTreeRefresh || batch.truncated,
      });
    }
  }

  private applyVaultChanges(batch: VaultChangeBatchView): void {
    useVaultTreeStore.getState().applyVaultChanges(batch);
    useVaultTagsStore.getState().apply(batch);
    useBacklinksStore.getState().apply(batch);
    useOutgoingLinksStore.getState().apply(batch);
    useAssetsStore.getState().applyVaultChanges(batch);
  }

  private resetVaultStores(): void {
    useVaultTagsStore.getState().reset();
    void useVaultTagsStore.getState().loadRecords();
    useBacklinksStore.getState().reset();
    useOutgoingLinksStore.getState().reset();
    useVaultTreeStore.getState().reset();
    useAssetsStore.getState().reset();
    useIndexingStore.getState().reset();
  }

  private revalidateVaultStores(): void {
    void useVaultTagsStore.getState().load();
    useBacklinksStore.getState().invalidateAll();
    useOutgoingLinksStore.getState().invalidateAll();
    void refreshVaultTree();
    void refreshAssets();
    // Graph components subscribe to the external files topic for link moves;
    // a pull/reindex has no per-path event, so emit a flag-only batch.
    this.emit("vault:files-changed", {
      changes: [],
      paths: new Set(),
      needsTreeRefresh: false,
      needsLinkRefresh: true,
      truncated: false,
    });
  }

  /**
   * Pulls the host's absolute revision. Only a revision ahead of the last
   * applied batch means an event was dropped; a generation move restarts the
   * stores. Kept out of the per-store code so there is exactly one listener.
   */
  private async pullVaultRevision(): Promise<void> {
    try {
      const host = await invoke<VaultRevisionSnapshot>("get_vault_revision");
      if (!this.initialized) return;

      if (
        this.lastGeneration !== null &&
        host.generation !== this.lastGeneration
      ) {
        this.resetVaultStores();
        this.lastGeneration = host.generation;
        this.lastRevision = host.revision;
        this.revalidateVaultStores();
        return;
      }

      if (this.lastGeneration === null) {
        this.lastGeneration = host.generation;
        this.lastRevision = host.revision;
        return;
      }

      if (host.revision > (this.lastRevision ?? 0)) {
        this.lastRevision = host.revision;
        this.revalidateVaultStores();
      }
    } catch (err) {
      console.error("[AppEventBridge] get_vault_revision failed:", err);
    }
  }

  private scheduleFlush(): void {
    if (this.timerId !== null) return;
    this.timerId = (typeof requestAnimationFrame !== "undefined"
      ? requestAnimationFrame(() => this.flushFileChanges())
      : setTimeout(() => this.flushFileChanges(), 16)) as unknown as number;
  }

  private clearPendingFileChanges(): void {
    this.pendingFileChanges.clear();
    this.resetPendingFlags();
    if (this.timerId !== null) {
      if (typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(this.timerId);
      } else {
        clearTimeout(this.timerId);
      }
      this.timerId = null;
    }
  }

  private resetPendingFlags(): void {
    this.pendingNeedsLinkRefresh = false;
    this.pendingNeedsAssetsRefresh = false;
    this.pendingTruncated = false;
  }
}

function toFileChangeKind(kind: VaultChangeKind): FileChangeEvent["kind"] {
  if (kind === "created") return "created";
  if (kind === "removed") return "deleted";
  return "modified";
}

export const appEventBridge = AppEventBridge.getInstance();
