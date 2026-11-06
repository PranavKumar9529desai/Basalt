import { Badge } from "@workspace/ui/components/ui/badge";
import { useEffect, useState } from "react";
import { pluginEventBus } from "../lib/pluginEventBus";
import { parsePluginPayload } from "../lib/parsePayload";

interface PluginViewHostProps {
  viewId: string;
  title: string;
  pluginId: string;
}

/**
 * PluginViewHost — dynamic, reactive host container for plugin-contributed dock views (ADR-048).
 *
 * Subscribes to events from the WASM guest on `plugin://event` for channel `${pluginId}:view:${viewId}`
 * or `${pluginId}:state` to display live guest-driven UI state.
 */
export function PluginViewHost({
  viewId,
  title,
  pluginId,
}: PluginViewHostProps) {
  const [data, setData] = useState<unknown | null>(null);

  useEffect(() => {
    const channel1 = `${pluginId}:view:${viewId}`;
    const channel2 = `${pluginId}:state`;

    const handlePayload = (payload: unknown) => {
      setData(parsePluginPayload(payload));
    };

    const unsub1 = pluginEventBus.on(channel1, handlePayload);
    const unsub2 = pluginEventBus.on(channel2, handlePayload);

    return () => {
      unsub1();
      unsub2();
    };
  }, [pluginId, viewId]);

  return (
    <div className="flex h-full flex-col gap-3 p-4 text-[var(--sat-text-primary)] overflow-y-auto select-none">
      <div className="flex items-center justify-between pb-2 border-b border-[var(--sat-layout-border)]">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          <Badge
            variant="outline"
            className="border-[var(--sat-layout-border)] text-[var(--sat-type-xs)] text-[var(--sat-text-muted)] px-1.5 py-0"
          >
            {pluginId}
          </Badge>
        </div>
      </div>

      {data !== null ? (
        <div className="flex flex-col gap-2 text-xs">
          {typeof data === "string" ? (
            <p className="text-[var(--sat-text-secondary)] whitespace-pre-wrap">
              {data}
            </p>
          ) : Array.isArray(data) ? (
            <ul className="space-y-1">
              {data.map((item, i) => (
                <li
                  key={i}
                  className="p-2 rounded bg-[var(--sat-surface-2)] text-[var(--sat-text-primary)] border border-[var(--sat-layout-border)]"
                >
                  {typeof item === "object"
                    ? JSON.stringify(item)
                    : String(item)}
                </li>
              ))}
            </ul>
          ) : (
            <pre className="p-2 rounded bg-[var(--sat-surface-2)] text-[var(--sat-type-sm)] font-mono text-[var(--sat-text-primary)] border border-[var(--sat-layout-border)] overflow-x-auto">
              {JSON.stringify(data, null, 2)}
            </pre>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center h-32 text-center text-xs text-[var(--sat-text-muted)] gap-1">
          <p>Ready for plugin updates</p>
          <span className="text-[var(--sat-type-xs)] opacity-70">
            Channel: {pluginId}:view:{viewId}
          </span>
        </div>
      )}
    </div>
  );
}
