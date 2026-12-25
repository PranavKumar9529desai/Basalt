import { useLayoutEffect, useRef } from "react";
import {
  mountPluginViewHost,
  type PluginViewHostHandle,
} from "./PluginViewHost.native";

interface PluginViewHostProps {
  viewId: string;
  title: string;
  pluginId: string;
}

/**
 * PluginViewHost — dynamic, reactive host container for plugin-contributed
 * dock views (ADR-049). Thin React adapter over `mountPluginViewHost`
 * (wrapper cleanup deferred to #647).
 */
export function PluginViewHost({
  viewId,
  title,
  pluginId,
}: PluginViewHostProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<PluginViewHostHandle | null>(null);
  const propsRef = useRef({ viewId, title, pluginId });
  propsRef.current = { viewId, title, pluginId };

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountPluginViewHost(host, {
      viewId: propsRef.current.viewId,
      title: propsRef.current.title,
      pluginId: propsRef.current.pluginId,
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
      host.replaceChildren();
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({ viewId, title, pluginId });
  }, [viewId, title, pluginId]);

  return <div ref={hostRef} />;
}
