/**
 * Shell — Pure workspace layout.
 *
 * Architecture: This component is responsible ONLY for composing the
 * visual layout of the workspace. Cross-feature state lives in
 * AppProvider (the "app context" views consume); views are
 * registered in registrations.ts and rendered by generic SideDocks
 * (ADR-018) — this file imports no feature panel directly.
 *
 * All initialization is owned by Boot (parent). This component
 * receives boot as a prop solely to seed the provider and to gate the
 * first-run splash.
 */

import { leafRegistry, LeafServicesProvider } from "@workspace/views";
import { HeaderBandRule } from "@workspace/ui/components/header-band";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  IconLayoutSidebarRightCollapse,
  IconLayoutSidebarRightExpand,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@workspace/ui/components/ui/tooltip";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  Suspense,
} from "react";

import {
  useTabsStore,
  TabsBar,
  PaneRenderer,
  TabDragGhost,
  type LeafRenderContext,
} from "../features/tabs";
import { parseFrontmatter } from "../features/editor/lib/frontmatter-parse";
import type { BootResult } from "../features/vault";
import { useVaultMutations } from "../features/vault/hooks/useVaultMutations";
import { VaultSplash } from "../features/vault/components/VaultSplash";
import type { PreviewDeps } from "../features/search";
import {
  AppProvider,
  useAppContext,
  useLeafServices,
  useShellCommands,
  useGestures,
  ViewHeader,
  startEditorContextSync,
  ttiMark,
} from "../shared";
import { setTaskContext } from "../features/tasks/lib/commands";
import "../features/search/lib/commands";
import { Ribbon } from "./Ribbon";
import { SideDock } from "./SideDock";
import "./registrations";
import { Overlays } from "./Overlays";

interface ShellProps {
  boot: BootResult;
}

export function Shell({ boot }: ShellProps) {
  const { isIndexing, status, pickAndSetVault } = useVaultMutations();

  if (!boot.vault_path) {
    return (
      <VaultSplash
        isIndexing={isIndexing}
        status={status}
        onOpenVault={pickAndSetVault}
      />
    );
  }

  return (
    <AppProvider vaultPath={boot.vault_path} initialTree={boot.tree}>
      <WorkspaceShell />
    </AppProvider>
  );
}

function WorkspaceShell() {
  // TTI: React has committed the workspace DOM (pre-paint). Splits the
  // "boot resolved → painted" gap into render+commit vs effects+frame cost.
  useLayoutEffect(() => ttiMark("shell_committed"), []);
  const ws = useAppContext();
  const leftCollapsed = useTabsStore(
    (s) => s.docks.left?.collapsed ?? false,
  );
  const rightCollapsed = useTabsStore(
    (s) => s.docks.right?.collapsed ?? true,
  );
  const dockSetCollapsed = useTabsStore((s) => s.dockSetCollapsed);

  const activateTab = useTabsStore((s) => s.activateTab);
  const closeTab = useTabsStore((s) => s.closeTab);
  const togglePinTab = useTabsStore((s) => s.togglePinTab);
  const handleTabSelect = useCallback(
    (tabId: string) => activateTab(tabId),
    [activateTab],
  );
  const handleTabClose = useCallback(
    (tabId: string) => closeTab(tabId, { force: true }),
    [closeTab],
  );
  const handleTabPinToggle = togglePinTab;

  useShellCommands(ws);
  useGestures();
  const leafServices = useLeafServices(ws);
  const { openNote, findNote } = ws;


  // Derive keybinding contexts (editorFocused) from the active-editor
  // authority — single owner, so pane churn can't leave stale flags.
  useEffect(() => startEditorContextSync(), []);

  // Tasks feature resolves the active note path outside React (commands).
  // Re-inject whenever the active note changes so closures stay fresh.
  const activePath = ws.activeNote?.path ?? null;
  useEffect(() => {
    setTaskContext({ getActivePath: () => activePath });
  }, [activePath]);
  // Reading-mode deps for the search preview, composed where editor + vault
  // services coexist. See features/search/types.ts (PreviewDeps) — ADR-029
  // full reading-mode parity. `parseFrontmatter` is a stable module fn and the
  // rest are stable callbacks, so the bag identity is stable across renders.
  const previewDeps = useMemo<PreviewDeps>(
    () => ({
      parseFrontmatter,
      runQuery: (dql: string) =>
        invoke<import("@workspace/editor").QueryResult>("run_query", {
          dql,
          path: "",
        }),
      runTasksQuery: (query: import("@workspace/editor").TaskQuery) =>
        invoke<import("@workspace/editor").QueryResult>("get_tasks", {
          query,
        }),
      resolveAsset: leafServices.resolveAsset ?? (() => null),
      onOpenLink: (name: string) => {
        const target = findNote(name) ?? findNote(`${name}.md`);
        if (target) openNote(target.path);
      },
      openExternalLink: (url: string) => {
        void openUrl(url);
      },
    }),
    [leafServices.resolveAsset, findNote, openNote],
  );

  const renderLeaf = useCallback(
    (ctx: LeafRenderContext) => {
      const tab = ctx.activeTab;
      if (!tab) return null;

      const leaf =
        leafRegistry.get(tab.leafType || "markdown") ??
        leafRegistry.get("markdown");
      if (!leaf) return null;
      const LeafComponent = leaf.component;

      return (
        <div className="flex h-full min-h-0 flex-col">
          <TabsBar
            paneId={ctx.paneId}
            onSelectTab={handleTabSelect}
            onCloseTab={handleTabClose}
            onPinToggle={handleTabPinToggle}
            rightSlot={
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="sat-ghost"
                      size="icon"
                      onClick={() => dockSetCollapsed("right", !rightCollapsed)}
                      aria-label="Toggle right sidebar"
                      aria-pressed={!rightCollapsed}
                      className="h-8 w-8 self-center"
                    >
                      {rightCollapsed ? (
                        <IconLayoutSidebarRightExpand size={16} stroke={1.5} />
                      ) : (
                        <IconLayoutSidebarRightCollapse size={16} stroke={1.5} />
                      )}
                    </Button>
                  }
                />
                <TooltipContent side="bottom">
                  <span>
                    {rightCollapsed ? "Expand right sidebar" : "Collapse right sidebar"}
                  </span>
                </TooltipContent>
              </Tooltip>
            }
          />
          <ViewHeader
            tab={tab}
            vaultPath={ws.vaultPath}
            canRename={leaf.type === "markdown"}
            canToggleMode={leaf.type === "markdown"}
          />
          <div
            className="relative flex min-h-0 flex-1 flex-col"
            data-basalt-pane-body=""
            data-pane-id={ctx.paneId}
          >
            <LeafServicesProvider services={leafServices}>
              <Suspense
                fallback={
                  <div className="flex h-full w-full items-center justify-center text-[var(--sat-text-muted)] text-xs">
                    Loading…
                  </div>
                }
              >
                <LeafComponent tab={tab} paneId={ctx.paneId} />
              </Suspense>
            </LeafServicesProvider>
          </div>
        </div>
      );
    },
    [
      leafServices,
      ws.vaultPath,
      handleTabSelect,
      handleTabClose,
      handleTabPinToggle,
      rightCollapsed,
      dockSetCollapsed,
    ],
  );

  const root = useTabsStore((s) => s.root);


  return (
    <div className="flex flex-1 min-h-0 flex-col">
      <div className="grid flex-1 min-h-0 grid-cols-[auto_auto_1fr_auto] grid-rows-[36px_1fr] pt-1">
        <div className="col-start-1 row-span-full">
          <Ribbon
            sidebarOpen={!leftCollapsed}
            onToggleSidebar={() => dockSetCollapsed("left", !leftCollapsed)}
          />
        </div>

        <SideDock side="left" className="col-start-2 row-span-full" />

        <div className="col-start-3 row-span-full flex min-h-0 min-w-0 flex-col">
          <PaneRenderer node={root} renderLeaf={renderLeaf} />
        </div>

        <HeaderBandRule className="col-start-2 col-end-[-1] row-start-1 self-end" />

        <SideDock side="right" className="col-start-4 row-span-full" />
      </div>

      <Overlays
        contextMenu={ws.contextMenu}
        mutations={ws.mutations}
        controller={ws.controller}
        onConfirmDelete={ws.handleConfirmDeleteWithTabs}
        onSearchOpen={ws.openNote}
        onCreateNote={ws.createNoteFromQuery}
        previewDeps={previewDeps}
        taskModal={{
          getActivePath: () => ws.activeNote?.path ?? null,
        }}
      />

      <TabDragGhost />
    </div>
  );
}
