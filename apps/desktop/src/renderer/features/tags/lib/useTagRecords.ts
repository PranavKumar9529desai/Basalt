import { useSyncExternalStore } from "react";
import type { TagRecord } from "../types";
import type { TagRecordsController } from "./tagRecordsController";

const EMPTY_RECORDS: Record<string, TagRecord> = {};

/** Reactive React subscription to a vault-scoped `TagRecordsController`. */
export function useTagRecords(
  controller: TagRecordsController | null,
): Record<string, TagRecord> {
  return useSyncExternalStore(
    (listener) => (controller ? controller.subscribe(listener) : () => {}),
    () => (controller ? controller.getSnapshot() : EMPTY_RECORDS),
    () => (controller ? controller.getSnapshot() : EMPTY_RECORDS),
  );
}
