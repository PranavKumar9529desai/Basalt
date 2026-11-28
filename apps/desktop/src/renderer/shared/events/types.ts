import type {
  BootStageEvent,
  IndexingCompletePayload,
  IndexingProgressPayload,
} from "../../features/vault/types";
import type { VaultChangeBatchView } from "./vaultChangeIngress";

export type { VaultChangeBatchView } from "./vaultChangeIngress";

export type EventTopic =
  | "vault:changed"
  | "vault:stage"
  | "vault:indexing-progress"
  | "vault:indexing-complete"
  | "app:focus";

export type EventPayloadMap = {
  "vault:changed": VaultChangeBatchView;
  "vault:stage": BootStageEvent;
  "vault:indexing-progress": IndexingProgressPayload;
  "vault:indexing-complete": IndexingCompletePayload;
  "app:focus": void;
};

export type AppEventHandler<T extends EventTopic> = (
  payload: EventPayloadMap[T],
) => void;
