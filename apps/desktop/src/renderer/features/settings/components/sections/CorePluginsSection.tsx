import { resolveIcon } from "@workspace/ui/components/icons";
import type { ComponentType } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@workspace/ui/components/ui/tooltip";
import { useEnabledSections } from "../../lib/registry";
import { setSetting, useSetting } from "../../lib/settings-data";
import { useSettingsModalStore } from "../../store";
import { SettingToggle } from "../controls";
import { SettingGroup } from "../layout/SettingGroup";
import { SettingItem } from "../layout/SettingItem";

export interface CorePluginMeta {
  id: string;
  name: string;
  description: string;
  icon: ComponentType<{ size?: number; className?: string }>;
}

/** First-party core plugin roster shown by the manager (spec §5.6). */
export const CORE_PLUGINS: CorePluginMeta[] = [
  {
    id: "backlinks",
    name: "Backlinks",
    description: "Backlinks dock view and note backlinks.",
    icon: resolveIcon("link")!,
  },
  {
    id: "canvas",
    name: "Canvas",
    description: "Infinite spatial note board.",
    icon: resolveIcon("layout-grid")!,
  },
  {
    id: "command-palette",
    name: "Command palette",
    description: "Quick command launcher.",
    icon: resolveIcon("terminal2")!,
  },
  {
    id: "dailies",
    name: "Daily notes",
    description: "Daily journal note creation.",
    icon: resolveIcon("calendar")!,
  },
  {
    id: "periodic-notes",
    name: "Periodic notes",
    description: "Weekly, monthly, quarterly, and yearly notes.",
    icon: resolveIcon("calendar")!,
  },
  {
    id: "file-recovery",
    name: "File recovery",
    description: "Restore deleted notes within seven days.",
    icon: resolveIcon("history")!,
  },
  {
    id: "graph",
    name: "Graph view",
    description: "Interactive force-directed graph.",
    icon: resolveIcon("graph")!,
  },
  {
    id: "quick-switcher",
    name: "Quick switcher",
    description: "Fuzzy file search.",
    icon: resolveIcon("arrows-exchange")!,
  },
  {
    id: "templates",
    name: "Templates",
    description: "Insertable note boilerplate.",
    icon: resolveIcon("clipboard-list")!,
  },
  {
    id: "tasks",
    name: "Tasks",
    description: "Native task management.",
    icon: resolveIcon("checkbox")!,
  },
];

/**
 * CorePluginsSection — the plugin manager tab (ADR-030 §1 (Settings Tab Registry) / spec §5.6).
 *
 * One row per core plugin: icon + name + description on the left; a
 * gear button (when the plugin has a registered settings tab, jumps
 * straight to it) and a master enable toggle on the right. The toggle
 * persists to `enabledPlugins` and gates the plugin's settings tab via
 * the registry's `isEnabled` predicate — disabling a plugin removes
 * its tab from the sidebar instantly.
 */
export function CorePluginsSection() {
  const enabled = useSetting("enabledPlugins");
  const sections = useEnabledSections();
  const setActiveSection = useSettingsModalStore((s) => s.setActiveSection);

  return (
    <SettingGroup>
      {CORE_PLUGINS.map((plugin) => {
        const Icon = plugin.icon;
        const section = sections.find((s) => s.pluginId === plugin.id);
        const checked = enabled[plugin.id] !== false;
        return (
          <SettingItem
            key={plugin.id}
            name={plugin.name}
            description={
              <span className="flex items-center gap-1.5">
                <Icon size={13} className="shrink-0" />
                {plugin.description}
              </span>
            }
          >
            {section && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => setActiveSection(section.id)}
                      aria-label={`Open ${plugin.name} settings`}
                      className="text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
                    >
                      <Icon size={14} />
                    </Button>
                  }
                />
                <TooltipContent>Settings</TooltipContent>
              </Tooltip>
            )}
            <SettingToggle
              checked={checked}
              onCheckedChange={(next) =>
                setSetting("enabledPlugins", { ...enabled, [plugin.id]: next })
              }
            />
          </SettingItem>
        );
      })}
    </SettingGroup>
  );
}
