import type {
  WorkspaceEventMap,
  WorkspaceEventSink,
  WorkspaceEventTopic,
} from "../../features/workspace";
import type { EventBus } from "./EventBus";

/** Adapt the App hub event bus to the workspace core's injected sink. */
export function createWorkspaceEventSink(events: EventBus): WorkspaceEventSink {
  return {
    emit<K extends WorkspaceEventTopic>(
      topic: K,
      payload: WorkspaceEventMap[K],
    ): void {
      const emit = events.emit.bind(events) as (
        topic: K,
        payload: WorkspaceEventMap[K],
      ) => void;
      emit(topic, payload);
    },
  };
}
