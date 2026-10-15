import { Badge } from "@workspace/ui/components/ui/badge";
import type { ViewProps } from "@workspace/views";
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type { PluginEventMessage } from "../features/plugins/types";

export interface PluginLeafHostProps extends ViewProps {
  leafType: string;
  pluginId: string;
}

/**
 * PluginLeafHost — dynamic container rendering main-workspace custom leaves (ADR-049).
 *
 * Backed by WASM or frontend plugins, listening for updates on `${pluginId}:leaf:${leafType}`
 * and `${pluginId}:leaf:${tab.id}`.
 */
export function PluginLeafHost({
  tab,
  paneId,
  leafType,
  pluginId,
}: PluginLeafHostProps) {
  const [data, setData] = useState<unknown | null>(null);

  useEffect(() => {
    let unlistenFn: (() => void) | null = null;
    const channel1 = `${pluginId}:leaf:${leafType}`;
    const channel2 = `${pluginId}:leaf:${tab.id}`;
    const channel3 = `${pluginId}:state`;

    listen<PluginEventMessage>("plugin://event", (event) => {
      if (event.payload.pluginId === pluginId) {
        if (
          event.payload.name === channel1 ||
          event.payload.name === channel2 ||
          event.payload.name === channel3
        ) {
          try {
            setData(JSON.parse(event.payload.payload));
          } catch {
            setData(event.payload.payload);
          }
        }
      }
    })
      .then((unlisten) => {
        unlistenFn = unlisten;
      })
      .catch(() => {});

    return () => {
      if (unlistenFn) unlistenFn();
    };
  }, [pluginId, leafType, tab.id]);

  return (
    <div className="flex h-full w-full flex-col bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] select-none overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-[var(--sat-text-primary)]">
            {tab.title || tab.path}
          </span>
          <Badge
            variant="outline"
            className="border-[var(--sat-layout-border)] text-[10px] text-[var(--sat-text-muted)] px-1.5 py-0"
          >
            {leafType}
          </Badge>
          <Badge
            variant="secondary"
            className="text-[10px] text-[var(--sat-text-secondary)] px-1 py-0"
          >
            {pluginId}
          </Badge>
        </div>
        <span className="text-[10px] text-[var(--sat-text-muted)]">
          Pane {paneId}
        </span>
      </div>

      <div className="flex-1 p-4 overflow-auto">
        {data !== null ? (
          <div className="flex flex-col gap-2 text-xs">
            {typeof data === "string" ? (
              <p className="text-[var(--sat-text-secondary)] whitespace-pre-wrap font-mono">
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
              <pre className="p-3 rounded bg-[var(--sat-surface-2)] text-[11px] font-mono text-[var(--sat-text-primary)] border border-[var(--sat-layout-border)] overflow-x-auto">
                {JSON.stringify(data, null, 2)}
              </pre>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-center text-xs text-[var(--sat-text-muted)] gap-2">
            <p className="font-medium text-[var(--sat-text-secondary)]">
              Dynamic Leaf Container
            </p>
            <span className="text-[11px] opacity-70">Target: {tab.path}</span>
            <span className="text-[10px] opacity-60">
              Channel: {pluginId}:leaf:{leafType}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
