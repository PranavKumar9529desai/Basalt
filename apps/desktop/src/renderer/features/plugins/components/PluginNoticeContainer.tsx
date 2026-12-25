import { useLayoutEffect, useRef } from "react";
import {
  mountPluginNoticeContainer,
  type PluginNoticeContainerHandle,
} from "./PluginNoticeContainer.native";

/**
 * Obsidian-parity Notice container: thin React adapter over
 * `mountPluginNoticeContainer` (wrapper cleanup deferred to #647).
 */
export function PluginNoticeContainer() {
  const handleRef = useRef<PluginNoticeContainerHandle | null>(null);

  useLayoutEffect(() => {
    const handle = mountPluginNoticeContainer();
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  return null;
}
