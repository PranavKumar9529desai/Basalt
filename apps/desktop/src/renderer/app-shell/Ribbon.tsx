import { memo } from "react";
import { commandService } from "@workspace/commands";
import { BasaltMark } from "@workspace/ui/components/brand";
import { Icon, BacklinksViewIcon, CalendarViewIcon, CanvasViewIcon, GraphViewIcon, TagsViewIcon } from "@workspace/ui/components/icons";
import { Ribbon as RibbonUI } from "@workspace/ui/components/ribbon";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts that must stay out of the boot graph
import { usePluginsStore } from "../features/plugins/store";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the search store module only; the search barrel re-exports DockSearch and would pull it into the boot graph
import { useSearchStore } from "../features/search/store";
import { useSettingsModalStore } from "../features/settings";
import { useTabsStore } from "../features/tabs";
import { isMacPlatform } from "./WindowControls";
import { DockToggleIcon } from "./DockControl";

export const Ribbon = memo(function Ribbon() {
  const openSearch = useSearchStore((s) => s.openSearch);
  const openSettings = useSettingsModalStore((s) => s.open);
  const openGraph = useTabsStore((s) => s.openView);
  const leftCollapsed = useTabsStore((s) => s.docks.left?.collapsed ?? false);
  const rightCollapsed = useTabsStore((s) => s.docks.right?.collapsed ?? true);
  // Active right-dock view (e.g. "tags", "backlinks", "daily-calendar") —
  // narrow primitive selector so unrelated dock changes don't re-render the
  // ribbon.
  const activeRightViewType = useTabsStore((s) => {
    const rightDock = s.docks.right;
    if (!rightDock || rightDock.collapsed) return null;
    for (const group of rightDock.groups) {
      const tab = group.activeTabId ? rightDock.tabs[group.activeTabId] : null;
      if (tab) return tab.viewType;
    }
    return null;
  });
  const dockSetCollapsed = useTabsStore((s) => s.dockSetCollapsed);
  const dockOpenView = useTabsStore((s) => s.dockOpenView);
  const dockOpen = !leftCollapsed;
  const onToggleDock = () => dockSetCollapsed("left", !leftCollapsed);
  const toggleRightDockView = (
    viewType: "backlinks" | "tags" | "daily-calendar",
  ) => {
    if (!rightCollapsed && activeRightViewType === viewType) {
      dockSetCollapsed("right", true);
      return;
    }
    dockOpenView("right", viewType, { expand: true });
  };

  const topItems = [
    {
      id: "backlinks",
      icon: <BacklinksViewIcon size={16} />,
      label: "Backlinks",
      onClick: () => toggleRightDockView("backlinks"),
    },
    {
      id: "tags",
      icon: <TagsViewIcon size={16} />,
      label: "Tags",
      onClick: () => toggleRightDockView("tags"),
    },
    {
      id: "search",
      icon: <Icon name="search" size={16} stroke={2} />,
      label: "Search",
      onClick: openSearch,
    },
    {
      id: "canvas",
      icon: <CanvasViewIcon size={16} />,
      label: "New canvas",
      onClick: () => commandService.execute("app:new-canvas"),
    },
    {
      id: "graph",
      icon: <GraphViewIcon size={16} />,
      label: "Open graph view",
      onClick: () => openGraph("graph", { title: "Graph" }),
    },
    {
      id: "templates",
      icon: <Icon name="template" size={16} stroke={2} />,
      label: "Insert template",
      onClick: () => commandService.execute("templates:insert"),
    },
    {
      id: "dailies",
      icon: <Icon name="calendar-event" size={16} stroke={2} />,
      label: "Open today's daily note",
      onClick: () => commandService.execute("dailies:open-today"),
    },
    {
      id: "daily-calendar",
      icon: <CalendarViewIcon size={16} />,
      label: "Open calendar",
      onClick: () => toggleRightDockView("daily-calendar"),
    },
    {
      id: "drawing",
      icon: <Icon name="pencil" size={16} stroke={2} />,
      label: "New drawing",
      onClick: () => commandService.execute("app:new-drawing"),
    },
    {
      id: "board",
      icon: <Icon name="layout-kanban" size={16} stroke={2} />,
      label: "New board",
      onClick: () => commandService.execute("kanban:create-board"),
    },
    {
      id: "new-calendar",
      icon: <Icon name="calendar-plus" size={16} stroke={2} />,
      label: "New calendar",
      onClick: () => commandService.execute("calendar:new"),
    },
  ];

  const pluginRibbonItems = usePluginsStore((s) => s.ribbonItems);
  const pluginItems = pluginRibbonItems.map((item) => ({
    id: `plugin-${item.pluginId}-${item.commandId}`,
    icon: <Icon name="plug" size={16} stroke={2} />,
    label: item.tooltip || item.commandId,
    onClick: () => {
      commandService.execute(item.commandId);
    },
  }));

  const allTopItems = [...topItems, ...pluginItems];

  // Windows/Linux keep the left toggle in the ribbon's band cell (Obsidian's
  // ribbon fallback); macOS re-parents it into the left edge header.
  const bandItem = isMacPlatform()
    ? undefined
    : {
        id: "file-tree",
        icon: <DockToggleIcon side="left" expanded={dockOpen} />,
        label: dockOpen ? "Collapse file tree" : "Expand file tree",
        onClick: onToggleDock,
      };

  const bottomItems = [
    {
      id: "brand",
      icon: (
        <BasaltMark
          size="xs"
          className="w-5 h-5 opacity-80 hover:opacity-100 transition-opacity"
        />
      ),
      label: "Basalt",
      onClick: openSettings,
    },
    {
      id: "settings",
      icon: <Icon name="settings" size={16} stroke={2} />,
      label: "Settings",
      onClick: openSettings,
    },
  ];

  const activeId = activeRightViewType;

  return (
    <RibbonUI
      bandItem={bandItem}
      topItems={allTopItems}
      bottomItems={bottomItems}
      activeId={activeId}
    />
  );
});
