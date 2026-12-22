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

/** Injected destination for workspace lifecycle invalidations. */
export interface WorkspaceEventSink {
  emit<K extends WorkspaceEventTopic>(
    topic: K,
    payload: WorkspaceEventMap[K],
  ): void;
}
