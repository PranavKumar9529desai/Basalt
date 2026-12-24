import { Badge } from "@workspace/ui/components/ui/badge";
import type { ViewProps } from "@workspace/views/contracts";
import { useEffect, useState } from "react";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts that must stay out of the boot graph
import { pluginEventBus } from "../../features/plugins/lib/pluginEventBus";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts that must stay out of the boot graph
import { parsePluginPayload } from "../../features/plugins/lib/parsePayload";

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
  leafId,
  leafType,
  pluginId,
}: PluginLeafHostProps) {
  const [data, setData] = useState<unknown | null>(null);

  useEffect(() => {
    const handlePayload = (payload: unknown) => {
      setData(parsePluginPayload(payload));
    };

    const unsub1 = pluginEventBus.on(
      `${pluginId}:leaf:${leafType}`,
      handlePayload,
    );
    const unsub2 = pluginEventBus.on(
      `${pluginId}:leaf:${tab.id}`,
      handlePayload,
    );
    const unsub3 = pluginEventBus.on(`${pluginId}:state`, handlePayload);

    return () => {
      unsub1();
      unsub2();
      unsub3();
    };
  }, [pluginId, leafType, tab.id]);

  return (
    <div className="flex h-full w-full flex-col bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] select-none overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]">
        <div className="flex items-center gap-2">
          <span className="sat-type-compact font-medium text-[var(--sat-text-primary)]">
            {tab.title || tab.path}
          </span>
          <Badge
            variant="outline"
            className="border-[var(--sat-layout-border)] sat-type-micro text-[var(--sat-text-muted)] px-1.5 py-0"
          >
            {leafType}
          </Badge>
          <Badge
            variant="secondary"
            className="sat-type-micro text-[var(--sat-text-secondary)] px-1 py-0"
          >
            {pluginId}
          </Badge>
        </div>
        <span className="sat-type-micro text-[var(--sat-text-muted)]">
          Leaf {leafId}
        </span>
      </div>

      <div className="flex-1 p-4 overflow-auto">
        {data !== null ? (
          <div className="flex flex-col gap-2 sat-type-compact">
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
              <pre className="p-3 rounded bg-[var(--sat-surface-2)] sat-type-label font-mono text-[var(--sat-text-primary)] border border-[var(--sat-layout-border)] overflow-x-auto">
                {JSON.stringify(data, null, 2)}
              </pre>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-center sat-type-compact text-[var(--sat-text-muted)] gap-2">
            <p className="font-medium text-[var(--sat-text-secondary)]">
              Dynamic Leaf Container
            </p>
            <span className="sat-type-label opacity-70">Target: {tab.path}</span>
            <span className="sat-type-micro opacity-60">
              Channel: {pluginId}:leaf:{leafType}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
