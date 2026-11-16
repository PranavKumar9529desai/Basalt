import type {
  BootStageEvent,
  FileChangeEvent,
  IndexingCompletePayload,
  IndexingProgressPayload,
} from "../../features/vault/types";

export type EventTopic =
  | "vault:files-changed"
  | "vault:stage"
  | "vault:indexing-progress"
  | "vault:indexing-complete"
  | "vault:data-changed"
  | "app:focus";

/** Closed set of vault-derived read groups (ADR-107). */
export type VaultDataFamily = "tree" | "tags" | "links" | "assets";

/** One drained mutation batch from the host change journal (ADR-107). */
export interface DataChangedEvent {
  generation: number;
  revision: number;
  families: VaultDataFamily[];
  paths: string[];
}

export interface BatchedFileChangeEvent {
  changes: FileChangeEvent[];
  /** Set of touched paths for O(1) membership testing in views */
  paths: Set<string>;
  /** True if any change in the batch warrants file tree re-scanning */
  needsTreeRefresh: boolean;
}

export type EventPayloadMap = {
  "vault:files-changed": BatchedFileChangeEvent;
  "vault:stage": BootStageEvent;
  "vault:indexing-progress": IndexingProgressPayload;
  "vault:indexing-complete": IndexingCompletePayload;
  "vault:data-changed": DataChangedEvent;
  "app:focus": void;
};

export type AppEventHandler<T extends EventTopic> = (
  payload: EventPayloadMap[T],
) => void;
