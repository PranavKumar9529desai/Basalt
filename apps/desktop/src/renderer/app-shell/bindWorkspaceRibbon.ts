import type { CommandService } from "@workspace/commands";
import { mountVanillaTooltip } from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils";
import {
  getPluginRegistrySnapshot,
  subscribePluginHostClient,
} from "../features/plugins";
import {
  type Workspace,
  type WorkspaceRibbonItem,
} from "../features/workspace";
import type { App } from "../shared/app";
import { openDockView } from "../shared/actions/workspaceLeaves";
import { isMacPlatform } from "./windowControlsController";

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
 * plugin ribbon items, bottom settings controls, and active right-dock
 * highlight tracking. Returns a disposer for all subscriptions.
 */
export function bindWorkspaceRibbon(
  workspace: Workspace,
  events: App["events"],
  commands: CommandService,
): () => void {
  const store = new DisposableStore();
  let itemTooltipStore = new DisposableStore();
  store.add(() => itemTooltipStore.dispose());
  const ribbon = workspace.leftRibbon;
  ribbon.setLeftDockToggleHidden(isMacPlatform());

  const mountControlTooltip = (
    triggerEl: HTMLElement,
    text: string,
    side: "right" | "bottom",
    targetStore: DisposableStore,
  ) => {
    if (!text) return;
    const tip = mountVanillaTooltip({ triggerEl, text, side });
    targetStore.add(() => tip.destroy());
  };

  mountControlTooltip(
    ribbon.leftDockToggleEl,
    ribbon.leftDockToggleEl.getAttribute("aria-label") ?? "Toggle left dock",
    "right",
    store,
  );
  mountControlTooltip(
    workspace.rightDockToggleEl,
    workspace.rightDockToggleEl.getAttribute("aria-label") ?? "Toggle right dock",
    "bottom",
    store,
  );

  const syncRibbonTooltips = () => {
    itemTooltipStore.dispose();
    itemTooltipStore = new DisposableStore();
    for (const group of [ribbon.topEl, ribbon.bottomEl]) {
      for (const el of Array.from(
        group.querySelectorAll<HTMLElement>("[data-ribbon-item-id]"),
      )) {
        const label = el.getAttribute("aria-label") ?? "";
        mountControlTooltip(el, label, "right", itemTooltipStore);
      }
    }
  };

  const coreTopItems: WorkspaceRibbonItem[] = [
    {
      id: "new-note",
      icon: "file-plus",
      label: "New note",
      onClick: () => void commands.execute("app:new-file"),
    },
    {
      id: "backlinks",
      icon: "links-coming-in",
      label: "Backlinks",
      onClick: () => toggleRightDockView(workspace, "backlinks"),
    },
    {
      id: "tags",
      icon: "tags",
      label: "Tags",
      onClick: () => toggleRightDockView(workspace, "tags"),
    },
    {
      id: "search",
      icon: "search",
      label: "Search",
      onClick: () => void commands.execute("search:open"),
    },
    {
      id: "canvas",
      icon: "layout-dashboard",
      label: "New canvas",
      onClick: () => void commands.execute("app:new-canvas"),
    },
    {
      id: "graph",
      icon: "git-fork",
      label: "Open graph view",
      onClick: () => void commands.execute("graph:open"),
    },
    {
      id: "templates",
      icon: "files",
      label: "Insert template",
      onClick: () => void commands.execute("templates:insert"),
    },
    {
      id: "dailies",
      icon: "calendar",
      label: "Open today's daily note",
      onClick: () => void commands.execute("dailies:open-today"),
    },
    {
      id: "daily-calendar",
      icon: "calendar-days",
      label: "Open calendar",
      onClick: () => toggleRightDockView(workspace, "daily-calendar"),
    },
    {
      id: "bases",
      icon: "layout-list",
      label: "Create new base",
      onClick: () => void commands.execute("bases:create"),
    },
    {
      id: "drawing",
      icon: "excalidraw",
      label: "New drawing",
      onClick: () => void commands.execute("app:new-drawing"),
    },
    {
      id: "board",
      icon: "layout-kanban",
      label: "New board",
      onClick: () => void commands.execute("kanban:create-board"),
    },
    {
      id: "new-calendar",
      icon: "calendar-range",
      label: "New calendar",
      onClick: () => void commands.execute("calendar:new"),
    },
  ];

  const bottomItems: WorkspaceRibbonItem[] = [
    {
      id: "settings",
      icon: "settings",
      label: "Settings",
      onClick: () => void commands.execute("app:open-settings"),
    },
  ];

  const syncPluginItems = () => {
    const items: WorkspaceRibbonItem[] =
      getPluginRegistrySnapshot().ribbonItems.map((item) => ({
        id: `plugin-${item.pluginId}-${item.commandId}`,
        icon: "plug",
        label: item.tooltip || item.commandId,
        onClick: () => void commands.execute(item.commandId),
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
  syncRibbonTooltips();
  syncActiveHighlight();

  let prevPluginItems = getPluginRegistrySnapshot().ribbonItems;
  store.add(
    subscribePluginHostClient(() => {
      const next = getPluginRegistrySnapshot().ribbonItems;
      if (next !== prevPluginItems) {
        prevPluginItems = next;
        syncPluginItems();
        syncRibbonTooltips();
      }
    }),
  );
  store.add(events.on("workspace:active-leaf-changed", syncActiveHighlight));
  store.add(events.on("workspace:tabs-changed", syncActiveHighlight));
  store.add(events.on("workspace:layout-changed", syncActiveHighlight));
  store.add(events.on("workspace:leaves-changed", syncActiveHighlight));

  return () => store.dispose();
}
