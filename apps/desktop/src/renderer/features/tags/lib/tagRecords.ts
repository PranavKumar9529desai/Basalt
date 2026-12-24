import { useSyncExternalStore } from "react";
import {
  TagRecordsController,
  type TagRecordsFetcher,
} from "./tagRecordsController";

export type { TagRecordsFetcher } from "./tagRecordsController";

/**
 * One module snapshot shared by the Tags pane (which writes) and
 * `TagColorStyles` (which renders): components load it through
 * `app.endpoints.queries.get_tag_records` on mount; writes publish the stored
 * row so every surface updates together.
 */
const controller = new TagRecordsController();

export function loadTagRecords(fetch: TagRecordsFetcher): Promise<void> {
  return controller.load(fetch);
}

/** Clear the snapshot and mark it dirty (vault reset); next load refetches. */
export function resetTagRecords(): void {
  controller.reset();
}

export async function setTagRecordColor(
  key: string,
  color: string | null,
): Promise<void> {
  return controller.setColor(key, color);
}

export async function toggleTagRecordPinned(key: string): Promise<void> {
  return controller.togglePinned(key);
}

/** Reactive read of the shared records snapshot. */
export function useTagRecords(): ReturnType<
  TagRecordsController["getSnapshot"]
> {
  return useSyncExternalStore(
    (listener) => controller.subscribe(listener),
    () => controller.getSnapshot(),
    () => controller.getSnapshot(),
  );
}
