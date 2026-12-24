import type { VaultChangeBatch } from "@workspace/platform";

export interface VaultChangeBatchView extends VaultChangeBatch {
  paths: Set<string>;
}

export interface BootStagePayload {
  generation: number;
  stage: string;
}

export interface IndexingProgressPayload {
  total: number;
  indexed: number;
  percentage: number;
  phase: string;
}

export interface IndexingCompletePayload {
  total: number;
  duration_ms: number;
}

export interface ThemeBundlePayload {
  compiledCss: string;
  enabledSnippets: string[];
  customTheme: string | null;
  mtimes: Record<string, number>;
}

export interface VaultRevisionPayload {
  generation: number;
  revision: number;
}

export interface VaultResetPayload {
  ingressEpoch: number;
  generation: number | null;
  reason: string;
}

export interface VaultRevalidatedPayload {
  generation: number;
  revision: number;
  previousRevision: number;
}

export type VaultEventDroppedReason =
  | "stale-generation"
  | "stale-revision"
  | "generation-mismatch"
  | "stale-ingress-epoch";

export interface VaultEventDroppedPayload {
  topic: string;
  reason: VaultEventDroppedReason;
  terminal: boolean;
  droppedEvents: number;
  ingressEpoch: number;
  generation: number | null;
}

export interface SettingsChangedPayload {
  key: string;
  value: unknown;
}

export interface PluginsChangedPayload {
  revision: number;
}

export type WorkspaceLayoutChangeKind =
  | "split"
  | "resize"
  | "dock"
  | "stacked"
  | "hydrate";

export interface WorkspaceActiveLeafPayload {
  previousLeafId: string | null;
  activeLeafId: string | null;
}

export interface WorkspaceTabsChangedPayload {
  paneId: string;
  kind: "insert" | "remove" | "reorder";
}

export interface WorkspaceEventMap {
  "workspace:active-leaf-changed": WorkspaceActiveLeafPayload;
  "workspace:active-note-changed": WorkspaceActiveLeafPayload;
  "workspace:leaves-changed": { kind: "mounted" };
  "workspace:tabs-changed": WorkspaceTabsChangedPayload;
  "workspace:layout-changed": { kind: WorkspaceLayoutChangeKind };
}

export type WorkspaceEventTopic = keyof WorkspaceEventMap;

export interface WorkspaceEventSink {
  emit<K extends WorkspaceEventTopic>(
    topic: K,
    payload: WorkspaceEventMap[K],
  ): void;
}

export interface AppEventMap extends WorkspaceEventMap {
  "vault:changed": VaultChangeBatchView;
  "vault:external-changed": VaultChangeBatchView;
  "vault:structure-changed": VaultChangeBatchView;
  "vault:links-changed": VaultChangeBatchView;
  "vault:event-dropped": VaultEventDroppedPayload;
  "vault:reset": VaultResetPayload;
  "vault:stage": BootStagePayload;
  "vault:indexing-progress": IndexingProgressPayload;
  "vault:indexing-complete": IndexingCompletePayload;
  "vault:revalidated": VaultRevalidatedPayload;
  "theme:bundle-updated": ThemeBundlePayload;
  "settings:changed": SettingsChangedPayload;
  "plugins:changed": PluginsChangedPayload;
  "bookmarks:changed": void;
  "app:focus": void;
}

export type AppEventTopic = keyof AppEventMap;

export type AppEventHandler<T extends AppEventTopic> = (
  payload: AppEventMap[T],
) => void;

export interface LinkTargetResult {
  type: "note" | "folder" | "asset";
  path: string;
  name: string;
}

export interface FocusTargetLike {
  addEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: unknown,
  ): void;
  removeEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: unknown,
  ): void;
  visibilityState?: string;
}

export interface NoteOutline {
  headings: string[];
  blocks: string[];
}

type AnyHandler = (payload: never) => void;

export class EventBus {
  private listeners = new Map<AppEventTopic, Set<AnyHandler>>();

  on<T extends AppEventTopic>(
    topic: T,
    listener: AppEventHandler<T>,
  ): () => void {
    let set = this.listeners.get(topic);
    if (!set) {
      set = new Set();
      this.listeners.set(topic, set);
    }
    const handler = listener as AnyHandler;
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  once<T extends AppEventTopic>(
    topic: T,
    listener: AppEventHandler<T>,
  ): () => void {
    const off = this.on(topic, (payload) => {
      off();
      listener(payload);
    });
    return off;
  }

  emit<T extends AppEventTopic>(
    topic: T,
    ...args: AppEventMap[T] extends void ? [] : [payload: AppEventMap[T]]
  ): void {
    const set = this.listeners.get(topic);
    if (!set || set.size === 0) return;
    const payload = args[0] as AppEventMap[T];
    for (const handler of Array.from(set)) {
      try {
        handler(payload as never);
      } catch (err) {
        console.error(`[EventBus] handler error on ${topic}:`, err);
      }
    }
  }

  clear(topic?: AppEventTopic): void {
    if (topic === undefined) {
      this.listeners.clear();
      return;
    }
    this.listeners.delete(topic);
  }

  listenerCount(topic?: AppEventTopic): number {
    if (topic !== undefined) return this.listeners.get(topic)?.size ?? 0;
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }
}
