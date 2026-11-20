import { Icon } from "@workspace/ui/components/icons";
import { Badge } from "@workspace/ui/components/ui/badge";
import { Button } from "@workspace/ui/components/ui/button";
import { useEffect } from "react";

import type { PluginStatus } from "../../../plugins/types";
import { useCommunityPlugins } from "../../lib/communityPluginContext";
import { SettingToggle } from "../controls";
import { SettingGroup } from "../layout/SettingGroup";
import { SettingItem } from "../layout/SettingItem";

function StatusBadge({ status }: { status: PluginStatus }) {
  if (status.kind === "loaded") {
    return (
      <Badge className="border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] text-[var(--sat-state-success)]">
        Loaded
      </Badge>
    );
  }
  if (status.kind === "failed") {
    return (
      <Badge className="border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] text-[var(--sat-state-danger)]">
        Failed
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-[var(--sat-text-muted)]">
      Disabled
    </Badge>
  );
}

/**
 * CommunityPluginsSection — third-party WASM plugin manager (T12). One row
 * per plugin hosted in `.basalt/plugins/`: name, version, status badge, a
 * capabilities badge strip, the load-failure reason when present, and an
 * enable/disable toggle backed by the plugins store.
 */
export function CommunityPluginsSection() {
  const { plugins, isLoading, error, loadPlugins, togglePlugin } =
    useCommunityPlugins();

  useEffect(() => {
    void loadPlugins();
  }, [loadPlugins]);

  if (isLoading && plugins.length === 0) {
    return (
      <p className="sat-type-compact text-[var(--sat-text-muted)]">
        Loading community plugins…
      </p>
    );
  }

  if (plugins.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <p className="sat-type-compact leading-relaxed text-[var(--sat-text-muted)]">
          No community plugins installed. Place plugin directories in
          `.basalt/plugins/`.
        </p>
        <div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadPlugins()}
            className="flex items-center gap-1.5 sat-type-compact"
          >
            <Icon name="refresh" size={14} />
            Reload plugins
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between pb-1">
        <span className="sat-type-compact text-[var(--sat-text-muted)]">
          {plugins.length} plugin{plugins.length === 1 ? "" : "s"} installed
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadPlugins()}
          disabled={isLoading}
          className="flex h-7 items-center gap-1.5 px-2.5 sat-type-compact"
        >
          <Icon name="refresh" size={13} className={isLoading ? "animate-spin" : ""} />
          Reload
        </Button>
      </div>

      {error && (
        <p className="sat-type-compact text-[var(--sat-state-danger)]">{error}</p>
      )}

      <SettingGroup>
        {plugins.map((plugin) => (
          <SettingItem
            key={plugin.id}
            name={plugin.name}
            description={
              <div className="flex flex-col gap-1.5">
                <span className="flex items-center gap-2">
                  <span className="sat-type-compact text-[var(--sat-text-muted)]">
                    v{plugin.version}
                  </span>
                  <StatusBadge status={plugin.status} />
                </span>
                {plugin.status.kind === "failed" && (
                  <span className="sat-type-compact text-[var(--sat-state-danger)]">
                    {plugin.status.reason}
                  </span>
                )}
                {plugin.capabilities.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <span className="sat-type-label text-[var(--sat-text-muted)]">
                      Capabilities:
                    </span>
                    {plugin.capabilities.map((cap) => (
                      <Badge
                        key={cap}
                        variant="outline"
                        className="h-4 border-[var(--sat-layout-border)] px-1.5 py-0 font-mono sat-type-micro text-[var(--sat-text-muted)]"
                      >
                        {cap}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            }
          >
            <SettingToggle
              checked={plugin.status.kind === "loaded"}
              onCheckedChange={(next) => void togglePlugin(plugin.id, next)}
            />
          </SettingItem>
        ))}
      </SettingGroup>
    </div>
  );
}
