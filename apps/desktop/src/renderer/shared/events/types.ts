import type { VaultChangeBatch } from "@workspace/platform";
import type {
  BootStageEvent,
  FileChangeEvent,
  IndexingCompletePayload,
  IndexingProgressPayload,
} from "../../features/vault/types";

export type EventTopic =
  | "vault:files-changed"
  | "vault:notes-changed"
  | "vault:stage"
  | "vault:indexing-progress"
  | "vault:indexing-complete"
  | "app:focus";

/**
 * One coalesced host change batch plus the path set views test membership
 * against (ADR-107 successor). Stores own their copy of derived data; the
 * batch carries identity and relevance flags only.
 */
export type VaultChangeBatchView = VaultChangeBatch & { paths: Set<string> };

export interface BatchedFileChangeEvent {
  changes: FileChangeEvent[];
  /** Set of touched paths for O(1) membership testing in views */
  paths: Set<string>;
  /** True if any change in the batch warrants file tree re-scanning */
  needsTreeRefresh: boolean;
  /** True when the batch carried a link-relevance flag (external batches). */
  needsLinkRefresh?: boolean;
  /** True when the batch carried an asset-relevance flag (external batches). */
  needsAssetsRefresh?: boolean;
  /** True when the host dropped changes; consumers re-derive. */
  truncated?: boolean;
}

export type EventPayloadMap = {
  "vault:files-changed": BatchedFileChangeEvent;
  "vault:notes-changed": VaultChangeBatchView;
  "vault:stage": BootStageEvent;
  "vault:indexing-progress": IndexingProgressPayload;
  "vault:indexing-complete": IndexingCompletePayload;
  "app:focus": void;
};

export type AppEventHandler<T extends EventTopic> = (
  payload: EventPayloadMap[T],
) => void;
