import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppEventHandler,
  BatchedFileChangeEvent,
  EventPayloadMap,
  EventTopic,
} from "./types";
import type {
  BatchFileChangeEvent,
  BootStageEvent,
  FileChangeEvent,
  IndexingCompletePayload,
  IndexingProgressPayload,
} from "../../features/vault/types";
import { useIndexingStore } from "../../features/vault";
import { normalizePath } from "@workspace/ui";
import { keybindingService } from "@workspace/keybindings";
import { flushBeforeQuit } from "../quitFlush";

export class AppEventBridge {
  private static instance: AppEventBridge | null = null;

  private activeVaultPath: string | null = null;
  private initialized = false;

  private subscribers = new Map<EventTopic, Set<(payload: unknown) => void>>();
  private tauriUnlisteners: UnlistenFn[] = [];

  // 16ms micro-batch buffer for file watcher events
  private pendingFileChanges = new Map<string, FileChangeEvent>();
  private timerId: number | null = null;

  static getInstance(): AppEventBridge {
    if (!AppEventBridge.instance) {
      AppEventBridge.instance = new AppEventBridge();
    }
    return AppEventBridge.instance;
  }

  /**
   * Initializes root Tauri listeners once at app boot.
   */
  async init(vaultPath: string | null): Promise<void> {
    if (this.initialized) {
      this.setSession(vaultPath);
      return;
    }
    this.initialized = true;
    this.setSession(vaultPath);

    // 1. Single Instance Focus Relay
    this.tauriUnlisteners.push(
      await listen<void>("app://instance-focus", () => {
        this.emit("app:focus", undefined);
      }),
    );

    // 2. Boot Stage Readiness
    this.tauriUnlisteners.push(
      await listen<BootStageEvent>("vault::stage", (event) => {
        this.emit("vault:stage", event.payload);
      }),
    );

    // 2b. Quit handshake: Rust prevented the window close and asks the
    //     webview to persist its unsaved documents first (see quitFlush.ts).
    this.tauriUnlisteners.push(
      await listen<void>("app://request-close", () => {
        void flushBeforeQuit();
      }),
    );

    // 3. File Watcher Events (ADR-070 coalesced batch sink)
    this.tauriUnlisteners.push(
      await listen<BatchFileChangeEvent>(
        "vault://batch-file-changed",
        (event) => {
          for (const change of event.payload.changes) {
            this.queueFileChange(change);
          }
        },
      ),
    );

    // 4. Indexing Progress Sinks
    this.tauriUnlisteners.push(
      await listen<IndexingProgressPayload>(
        "vault://indexing-progress",
        (event) => {
          useIndexingStore.getState().setProgress(event.payload);
          this.emit("vault:indexing-progress", event.payload);
        },
      ),
    );

    this.tauriUnlisteners.push(
      await listen<IndexingCompletePayload>(
        "vault://indexing-complete",
        (event) => {
          useIndexingStore.getState().setComplete(event.payload);
          this.emit("vault:indexing-complete", event.payload);
        },
      ),
    );

    // 5. Host-accelerated keybindings
    this.tauriUnlisteners.push(
      await listen<string>("app://accelerator", (event) => {
        keybindingService.handleAccelerated(event.payload);
      }),
    );
  }

  /** Vault the session is currently bound to; null before boot resolves. */
  get sessionVaultPath(): string | null {
    return this.activeVaultPath;
  }

  setSession(vaultPath: string | null): void {
    this.activeVaultPath = vaultPath;
    this.pendingFileChanges.clear();
    if (this.timerId !== null) {
      if (typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(this.timerId);
      } else {
        clearTimeout(this.timerId);
      }
      this.timerId = null;
    }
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

    if (this.timerId === null) {
      this.timerId = (
        typeof requestAnimationFrame !== "undefined"
          ? requestAnimationFrame(() => this.flushFileChanges())
          : setTimeout(() => this.flushFileChanges(), 16)
      ) as unknown as number;
    }
  }

  flushFileChanges(): void {
    this.timerId = null;
    if (this.pendingFileChanges.size === 0) return;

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
    };

    this.emit("vault:files-changed", batch);
  }

  destroy(): void {
    for (const unlisten of this.tauriUnlisteners) {
      unlisten();
    }
    this.tauriUnlisteners = [];
    this.subscribers.clear();
    this.pendingFileChanges.clear();
    if (this.timerId !== null) {
      if (typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(this.timerId);
      } else {
        clearTimeout(this.timerId);
      }
      this.timerId = null;
    }
    this.initialized = false;
  }
}

export const appEventBridge = AppEventBridge.getInstance();
