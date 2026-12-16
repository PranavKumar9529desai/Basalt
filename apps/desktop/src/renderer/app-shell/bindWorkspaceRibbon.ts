import { commandService } from "@workspace/commands";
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
      icon: { kind: "obsidian", name: "file-plus" },
      label: "New note",
      onClick: () => void commandService.execute("app:new-file"),
    },
    {
      id: "backlinks",
      icon: { kind: "obsidian", name: "links-coming-in" },
      label: "Backlinks",
      onClick: () => toggleRightDockView(workspace, "backlinks"),
    },
    {
      id: "tags",
      icon: { kind: "obsidian", name: "tags" },
      label: "Tags",
      onClick: () => toggleRightDockView(workspace, "tags"),
    },
    {
      id: "search",
      icon: { kind: "obsidian", name: "search" },
      label: "Search",
      onClick: () => void commandService.execute("search:open"),
    },
    {
      id: "canvas",
      icon: { kind: "obsidian", name: "layout-dashboard" },
      label: "New canvas",
      onClick: () => void commandService.execute("app:new-canvas"),
    },
    {
      id: "graph",
      icon: { kind: "obsidian", name: "git-fork" },
      label: "Open graph view",
      onClick: () => void commandService.execute("graph:open"),
    },
    {
      id: "templates",
      icon: { kind: "obsidian", name: "book-template" },
      label: "Insert template",
      onClick: () => void commandService.execute("templates:insert"),
    },
    {
      id: "dailies",
      icon: { kind: "obsidian", name: "calendar-check" },
      label: "Open today's daily note",
      onClick: () => void commandService.execute("dailies:open-today"),
    },
    {
      id: "daily-calendar",
      icon: { kind: "obsidian", name: "calendar-days" },
      label: "Open calendar",
      onClick: () => toggleRightDockView(workspace, "daily-calendar"),
    },
    {
      id: "drawing",
      icon: { kind: "glyph", name: "pencil" },
      label: "New drawing",
      onClick: () => void commandService.execute("app:new-drawing"),
    },
    {
      id: "board",
      icon: { kind: "glyph", name: "layout-kanban" },
      label: "New board",
      onClick: () => void commandService.execute("kanban:create-board"),
    },
    {
      id: "new-calendar",
      icon: { kind: "glyph", name: "calendar-plus" },
      label: "New calendar",
      onClick: () => void commandService.execute("calendar:new"),
    },
  ];

  const bottomItems: WorkspaceRibbonItem[] = [
    {
      id: "brand",
      icon: { kind: "brand" },
      label: "Basalt",
      onClick: () => void commandService.execute("app:open-settings"),
    },
    {
      id: "settings",
      icon: { kind: "obsidian", name: "settings" },
      label: "Settings",
      onClick: () => void commandService.execute("app:open-settings"),
    },
  ];

  const syncPluginItems = () => {
    const items: WorkspaceRibbonItem[] =
      getPluginRegistrySnapshot().ribbonItems.map((item) => ({
        id: `plugin-${item.pluginId}-${item.commandId}`,
        icon: { kind: "glyph", name: "plug" },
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
