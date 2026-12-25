import { useSyncExternalStore } from "react";
import type { TagRecord, TagRecordsServiceLike } from "../types";

const EMPTY_RECORDS: Record<string, TagRecord> = {};

/** Reactive React subscription to a vault-scoped tag-records service. */
export function useTagRecords(
  service: TagRecordsServiceLike | null | undefined,
): Record<string, TagRecord> {
  return useSyncExternalStore(
    (listener) => (service ? service.subscribe(listener) : () => {}),
    () => (service ? service.getSnapshot() : EMPTY_RECORDS),
    () => (service ? service.getSnapshot() : EMPTY_RECORDS),
  );
}
