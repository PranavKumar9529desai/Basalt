import { Badge } from "@workspace/ui/components/ui/badge";

interface PluginViewStubProps {
  viewId: string;
  title: string;
  pluginId?: string;
}

/**
 * PluginViewStub — placeholder panel for plugin-contributed dock views (T9).
 * Real custom UI is deferred to Phase 2; in Phase 0 this panel verifies the
 * view registration seam through viewRegistry end-to-end.
 */
export function PluginViewStub({
  viewId,
  title,
  pluginId,
}: PluginViewStubProps) {
  return (
    <div className="flex h-full flex-col gap-3 p-4 text-[var(--sat-text-primary)]">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-medium">{title}</h2>
        <Badge
          variant="outline"
          className="border-[var(--sat-layout-border)] text-[10px] text-[var(--sat-text-muted)]"
        >
          Plugin View
        </Badge>
      </div>
      <p className="text-xs text-[var(--sat-text-muted)]">
        Contributed by plugin{" "}
        <span className="font-mono text-[var(--sat-text-primary)]">
          {pluginId ?? viewId}
        </span>
        . Real plugin-rendered dock UI lands in Phase 2.
      </p>
    </div>
  );
}
