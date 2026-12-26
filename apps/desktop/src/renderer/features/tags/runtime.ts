/**
 * Boot-safe runtime entry (ADR-0150): pure tag-record controller + activation.
 * Views and React presentation stay in `index.ts`.
 */
import {
  createTagRecordsController,
  TagRecordsController,
  type TagRecordQueriesPort,
  type TagRecordsFetcher,
} from "./lib/tagRecordsController";
import type { TagRecord } from "./types";

export { TagRecordsController };
export type { TagRecordQueriesPort, TagRecordsFetcher };

export interface TagsRuntimeActivation {
  readonly id: "tags";
  readonly name: "tags";
  readonly controller: TagRecordsController;
  getSnapshot(): Record<string, TagRecord>;
  load(fetch: TagRecordsFetcher): Promise<void>;
  reset(): void;
  dispose(): void;
}

export interface TagsRuntimeDescriptor {
  readonly id: "tags";
  readonly name: "tags";
  activate(options?: {
    queries?: () => TagRecordQueriesPort;
  }): TagsRuntimeActivation;
}

export function activateTagsRuntime(options?: {
  queries?: () => TagRecordQueriesPort;
}): TagsRuntimeActivation {
  const controller = createTagRecordsController(options?.queries);
  return {
    id: "tags",
    name: "tags",
    controller,
    getSnapshot: () => controller.getSnapshot(),
    load: (fetch) => controller.load(fetch),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const tagsRuntimeDescriptor: TagsRuntimeDescriptor = Object.freeze({
  id: "tags",
  name: "tags",
  activate: activateTagsRuntime,
});
