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
  | "app:focus";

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
  "app:focus": void;
};

export type AppEventHandler<T extends EventTopic> = (
  payload: EventPayloadMap[T],
) => void;
