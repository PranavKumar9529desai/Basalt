import { commandService } from "@workspace/commands";
import { basaltMarkSvg } from "@workspace/ui/components/brand";
import { glyphSvg, obsidianIconSvg } from "@workspace/ui/components/icons";
import { DisposableStore } from "@workspace/utils";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts outside the boot graph
import {
  getPluginRegistrySnapshot,
  subscribePluginHostClient,
} from "../features/plugins/lib/pluginClientRef";
import {
  type Workspace,
  type WorkspaceRibbonItem,
} from "../features/workspace";
import { openDockView } from "../shared/actions/workspaceLeaves";
import { isMacPlatform } from "./WindowControls";

type RightDockRibbonView = "backlinks" | "tags" | "daily-calendar";

function activeRightDockViewType(workspace: Workspace): string | null {
  if (workspace.rightSplit.collapsed) return null;
  let found: string | null = null;
  workspace.iterateTabs((tabs) => {
    if (!workspace.rightSplit.isAncestorOf(tabs)) return true;
    const leaf = tabs.getActiveLeaf();
    if (leaf) {
      found = leaf.viewType;
      return false;
    }
    return true;
  });
  return found;
}

function toggleRightDockView(
  workspace: Workspace,
  viewType: RightDockRibbonView,
): void {
  if (
    !workspace.rightSplit.collapsed &&
    activeRightDockViewType(workspace) === viewType
  ) {
    workspace.rightSplit.collapse();
    return;
  }
  openDockView(workspace, "right", viewType);
}

/**
 * Populate `workspace.leftRibbon` with Basalt's workbench actions, dynamic
 * plugin ribbon items, bottom brand/settings controls, and active right-dock
 * highlight tracking. Returns a disposer for all subscriptions.
 */
export function bindWorkspaceRibbon(workspace: Workspace): () => void {
  const store = new DisposableStore();
  const ribbon = workspace.leftRibbon;
  ribbon.setLeftDockToggleHidden(isMacPlatform());

  const coreTopItems: WorkspaceRibbonItem[] = [
    {
      id: "new-note",
      iconSvg: obsidianIconSvg("file-plus", 16, 2),
      label: "New note",
      onClick: () => void commandService.execute("app:new-file"),
    },
    {
      id: "backlinks",
      iconSvg: obsidianIconSvg("links-coming-in", 16, 2),
      label: "Backlinks",
      onClick: () => toggleRightDockView(workspace, "backlinks"),
    },
    {
      id: "tags",
      iconSvg: obsidianIconSvg("tags", 16, 2),
      label: "Tags",
      onClick: () => toggleRightDockView(workspace, "tags"),
    },
    {
      id: "search",
      iconSvg: obsidianIconSvg("search", 16, 2),
      label: "Search",
      onClick: () => void commandService.execute("search:open"),
    },
    {
      id: "canvas",
      iconSvg: obsidianIconSvg("layout-dashboard", 16, 2),
      label: "New canvas",
      onClick: () => void commandService.execute("app:new-canvas"),
    },
    {
      id: "graph",
      iconSvg: obsidianIconSvg("git-fork", 16, 2),
      label: "Open graph view",
      onClick: () => void commandService.execute("graph:open"),
    },
    {
      id: "templates",
      iconSvg: obsidianIconSvg("book-template", 16, 2),
      label: "Insert template",
      onClick: () => void commandService.execute("templates:insert"),
    },
    {
      id: "dailies",
      iconSvg: obsidianIconSvg("calendar-check", 16, 2),
      label: "Open today's daily note",
      onClick: () => void commandService.execute("dailies:open-today"),
    },
    {
      id: "daily-calendar",
      iconSvg: obsidianIconSvg("calendar-days", 16, 2),
      label: "Open calendar",
      onClick: () => toggleRightDockView(workspace, "daily-calendar"),
    },
    {
      id: "drawing",
      iconSvg: glyphSvg("pencil", 16, 2),
      label: "New drawing",
      onClick: () => void commandService.execute("app:new-drawing"),
    },
    {
      id: "board",
      iconSvg: glyphSvg("layout-kanban", 16, 2),
      label: "New board",
      onClick: () => void commandService.execute("kanban:create-board"),
    },
    {
      id: "new-calendar",
      iconSvg: glyphSvg("calendar-plus", 16, 2),
      label: "New calendar",
      onClick: () => void commandService.execute("calendar:new"),
    },
  ];

  const bottomItems: WorkspaceRibbonItem[] = [
    {
      id: "brand",
      iconSvg: basaltMarkSvg(20),
      label: "Basalt",
      onClick: () => void commandService.execute("app:open-settings"),
    },
    {
      id: "settings",
      iconSvg: obsidianIconSvg("settings", 16, 2),
      label: "Settings",
      onClick: () => void commandService.execute("app:open-settings"),
    },
  ];

  const syncPluginItems = () => {
    const items: WorkspaceRibbonItem[] =
      getPluginRegistrySnapshot().ribbonItems.map((item) => ({
        id: `plugin-${item.pluginId}-${item.commandId}`,
        iconSvg: glyphSvg("plug", 16, 2),
        label: item.tooltip || item.commandId,
        onClick: () => void commandService.execute(item.commandId),
      }));
    ribbon.setPluginItems(items);
  };

  const syncActiveHighlight = () => {
    ribbon.setActiveItem(activeRightDockViewType(workspace));
    ribbon.setCollapsedState(workspace.leftSplit.collapsed);
  };

  for (const item of coreTopItems) ribbon.registerItem(item);
  for (const item of bottomItems) ribbon.registerItem({ ...item, section: "settings" });
  syncPluginItems();
  syncActiveHighlight();

  let prevPluginItems = getPluginRegistrySnapshot().ribbonItems;
  store.add(
    subscribePluginHostClient(() => {
      const next = getPluginRegistrySnapshot().ribbonItems;
      if (next !== prevPluginItems) {
        prevPluginItems = next;
        syncPluginItems();
      }
    }),
  );
  store.add(workspace.subscribe(syncActiveHighlight));

  return () => store.dispose();
}
