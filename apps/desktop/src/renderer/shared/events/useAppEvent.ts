import { useEffect, useRef } from "react";
import { appEventBridge } from "./AppEventBridge";
import type { AppEventHandler, EventTopic } from "./types";

/**
 * Subscribes to an AppEventBridge topic.
 * Teardown is synchronous in-memory Set deletion (O(1)),
 * immune to React 19 unlisten Promise races.
 */
export function useAppEvent<T extends EventTopic>(
  topic: T,
  handler: AppEventHandler<T>,
): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    return appEventBridge.subscribe(topic, (payload) => {
      handlerRef.current(payload);
    });
  }, [topic]);
}
