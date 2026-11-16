import {
  IconCalendarEvent,
  IconCalendarMonth,
  IconLayoutBoardSplit,
  IconLayoutKanban,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconLink,
  IconPencil,
  IconPlug,
  IconSearch,
  IconSettings,
  IconSitemap,
  IconTag,
  IconTemplate,
} from "@tabler/icons-react";
import { commandService } from "@workspace/commands";
import { BasaltMark } from "@workspace/ui/components/brand";
import { Ribbon as RibbonUI } from "@workspace/ui/components/ribbon";
import { usePluginsStore } from "../features/plugins";
import { useSearchStore } from "../features/search";
import { useSettingsModalStore } from "../features/settings";
import { useTabsStore } from "../features/tabs";
import { isMacPlatform } from "./WindowControls";

interface RibbonProps {
  dockOpen: boolean;
  onToggleDock: () => void;
}

/**
 * The ribbon — the far-left vertical bar of the workspace. Mirrors Obsidian's
 * ribbon: quick-access actions that stay visible even when the docks are
 * collapsed (Backlinks toggles right, Search opens, Settings opens).
 *
 * The file-tree toggle is the first (topmost) item here, taking the
 * top-left corner position of the workspace.
 */
export function Ribbon({ dockOpen, onToggleDock }: RibbonProps) {
  const openSearch = useSearchStore((s) => s.openSearch);
  const openSettings = useSettingsModalStore((s) => s.open);
  const openGraph = useTabsStore((s) => s.openView);
  const rightDock = useTabsStore((s) => s.docks.right);
  const dockSetCollapsed = useTabsStore((s) => s.dockSetCollapsed);
  const dockOpenView = useTabsStore((s) => s.dockOpenView);
  const rightCollapsed = rightDock?.collapsed ?? true;

  // Active right-dock view (e.g. "tags", "backlinks", "calendar") — the
  // ribbon highlights the item matching it, and re-clicking it collapses
  // the dock (Obsidian parity). Structural: derives viewType from the
  // dock's own activeTabId, never from a hardcoded view name.
  const activeRightViewType = (() => {
    if (rightCollapsed || !rightDock) return null;
    for (const group of rightDock.groups) {
      const tab = group.activeTabId ? rightDock.tabs[group.activeTabId] : null;
      if (tab) return tab.viewType;
    }
    return null;
  })();
  const toggleRightDockView = (viewType: "backlinks" | "tags" | "calendar") => {
    if (!rightCollapsed && activeRightViewType === viewType) {
      dockSetCollapsed("right", true);
      return;
    }
    dockOpenView("right", viewType, { expand: true });
  };

  // Obsidian pins the sidebar toggle into the ribbon's own 44x40 band cell:
  // `.workspace-ribbon .sidebar-toggle-button { position: absolute; top: 0;
  // inset-inline-start: 0; width: var(--ribbon-width) }`. It lives there in
  // both states — expanded and collapsed — and never enters the dock's tab
  // header.
  const DockToggleIcon = dockOpen
    ? IconLayoutSidebarLeftCollapse
    : IconLayoutSidebarLeftExpand;

  const topItems = [
    {
      id: "backlinks",
      icon: <IconLink size={16} stroke={2} />,
      label: "Backlinks",
      onClick: () => toggleRightDockView("backlinks"),
    },
    {
      id: "tags",
      icon: <IconTag size={16} stroke={2} />,
      label: "Tags",
      onClick: () => toggleRightDockView("tags"),
    },
    {
      id: "search",
      icon: <IconSearch size={16} stroke={2} />,
      label: "Search",
      onClick: openSearch,
    },
    {
      id: "canvas",
      icon: <IconLayoutBoardSplit size={16} stroke={2} />,
      label: "New canvas",
      onClick: () => commandService.execute("app:new-canvas"),
    },
    {
      id: "graph",
      icon: <IconSitemap size={16} stroke={2} />,
      label: "Open graph view",
      onClick: () => openGraph("graph", { title: "Graph" }),
    },
    {
      id: "templates",
      icon: <IconTemplate size={16} stroke={2} />,
      label: "Insert template",
      onClick: () => commandService.execute("templates:insert"),
    },
    {
      id: "dailies",
      icon: <IconCalendarEvent size={16} stroke={2} />,
      label: "Open today's daily note",
      onClick: () => commandService.execute("dailies:open-today"),
    },
    {
      id: "calendar",
      icon: <IconCalendarMonth size={16} stroke={2} />,
      label: "Open calendar",
      onClick: () => toggleRightDockView("calendar"),
    },
    {
      id: "drawing",
      icon: <IconPencil size={16} stroke={2} />,
      label: "New drawing",
      onClick: () => commandService.execute("app:new-drawing"),
    },
    {
      id: "board",
      icon: <IconLayoutKanban size={16} stroke={2} />,
      label: "New board",
      onClick: () => commandService.execute("kanban:create-board"),
    },
  ];

  const pluginRibbonItems = usePluginsStore((s) => s.ribbonItems);
  const pluginItems = pluginRibbonItems.map((item) => ({
    id: `plugin-${item.pluginId}-${item.commandId}`,
    icon: <IconPlug size={16} stroke={2} />,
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
        icon: <DockToggleIcon size={16} stroke={2} />,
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
      icon: <IconSettings size={16} stroke={2} />,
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
}
