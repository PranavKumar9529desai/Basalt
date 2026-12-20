import { useMemo, useRef, useState } from "react";
import { segmentsOf, stemOf } from "@workspace/ui";
import { BookOpenIcon, Icon, PenLineIcon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from "@workspace/ui/components/ui/context-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { folderPathFromUri, isFolderUri } from "@workspace/utils";
import { LeafHistoryControls, type RenameResult } from "@workspace/views";
import { useRenameSignalStore } from "../../features/editor";
import {
  type Workspace,
  type WorkspaceLeaf,
  WorkspaceSplit,
} from "../../features/workspace";
import {
  leafTabInfo,
  tabsOfLeaf,
} from "../actions/workspaceLeaves";
import { LeafHeaderTitle } from "./LeafHeaderTitle";

export interface LeafHeaderProps {
  leaf: WorkspaceLeaf;
  workspace: Workspace;
  headerKey?: string;
  viewName?: string;
  canRename: boolean;
  canToggleMode?: boolean;
  renameNote?: (
    tab: { id: string; path: string },
    newName: string,
  ) => Promise<RenameResult>;
  onRevealFolder?: (relPath: string) => void;
}

/**
 * Per-leaf `.view-header` bar portalled into `leaf.viewHeaderEl`: back/forward
 * history controls + context menus, folder breadcrumbs & inline rename title,
 * reading/edit toggle, and `⋮` pane/leaf actions menu.
 */
export function LeafHeader({
  leaf,
  workspace,
  headerKey,
  viewName,
  canRename,
  canToggleMode = false,
  renameNote,
  onRevealFolder,
}: LeafHeaderProps) {
  "use no memo";
  const [menuOpen, setMenuOpen] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  const tab = leafTabInfo(leaf);
  const isPinned = leaf.pinned;
  const viewMode = leaf.state.viewMode === "reading" ? "reading" : "edit";
  const isActive = workspace.activeLeaf === leaf;
  const hasMultiplePanes =
    workspace.rootSplit.children.length > 1 ||
    workspace.rootSplit.children.some((child) => child instanceof WorkspaceSplit);

  const { breadcrumbs, nameStem, displayTitle } = useMemo(() => {
    if (leaf.viewType === "graph" || tab.path === "view://graph") {
      return {
        breadcrumbs: [],
        nameStem: "Graph view",
        displayTitle: "Graph view",
      };
    }
    if (!tab.path || tab.path.startsWith("view://")) {
      const name = viewName ?? tab.title ?? leaf.viewType;
      return { breadcrumbs: [], nameStem: name, displayTitle: name };
    }
    if (isFolderUri(tab.path)) {
      const segments = segmentsOf(folderPathFromUri(tab.path));
      const folderSegments = segments.slice(0, -1);
      const crumbs = folderSegments.map((seg, idx) => ({
        name: seg,
        path: folderSegments.slice(0, idx + 1).join("/"),
      }));
      const folderName = segments[segments.length - 1] ?? "Vault";
      return {
        breadcrumbs: crumbs,
        nameStem: folderName,
        displayTitle: segments.join(" / ") || "Vault",
      };
    }
    const segments = segmentsOf(tab.path);
    if (segments.length === 0) {
      return { breadcrumbs: [], nameStem: tab.title, displayTitle: tab.title };
    }
    const folderSegments = segments.slice(0, -1);
    const crumbs = folderSegments.map((seg, idx) => ({
      name: seg,
      path: folderSegments.slice(0, idx + 1).join("/"),
    }));
    const lastPart = segments[segments.length - 1] ?? "";
    const stem = stemOf(lastPart) || lastPart;
    const fullDisplay =
      crumbs.length > 0
        ? `${crumbs.map((c) => c.name).join(" / ")} / ${stem}`
        : stem;
    return {
      breadcrumbs: crumbs,
      nameStem: stem,
      displayTitle: fullDisplay,
    };
  }, [leaf.viewType, tab.path, tab.title, viewName]);

  const copyText = (text: string) => {
    void navigator.clipboard?.writeText(text);
    setMenuOpen(false);
  };

  const handleModeClick = () => {
    const nextMode = viewMode === "reading" ? "edit" : "reading";
    leaf.setViewState(
      { state: { ...leaf.state, viewMode: nextMode } },
      { pushHistory: false },
    );
  };

  return (
    <div
      data-basalt-leaf-header=""
      data-header-key={headerKey}
      className="flex h-full w-full items-center gap-2 px-3 text-[var(--sat-text-primary)]"
    >
      <LeafHistoryControls leaf={leaf} />

      <div
        data-basalt-leaf-title-row=""
        className="relative flex min-w-0 flex-1 items-center overflow-hidden"
      >
        <LeafHeaderTitle
          tab={tab}
          breadcrumbs={breadcrumbs}
          nameStem={nameStem}
          displayTitle={displayTitle}
          canEdit={canRename && Boolean(renameNote)}
          isActive={isActive}
          renameNote={renameNote}
          onRevealFolder={onRevealFolder}
          onConsumeRenameOnOpen={() => {
            if (leaf.state.renameOnOpen) {
              leaf.setViewState(
                { state: { ...leaf.state, renameOnOpen: false } },
                { pushHistory: false },
              );
            }
          }}
        />
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        {canToggleMode && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={viewMode === "reading" ? "Edit note" : "Reading view"}
                  onClick={handleModeClick}
                  className="text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
                >
                  {viewMode === "reading" ? (
                    <PenLineIcon size={14} />
                  ) : (
                    <BookOpenIcon size={14} />
                  )}
                </Button>
              }
            />
            <TooltipContent side="bottom">
              <span>
                {viewMode === "reading"
                  ? "Edit note (Ctrl/Cmd+E)"
                  : "Reading view (Ctrl/Cmd+E)"}
              </span>
            </TooltipContent>
          </Tooltip>
        )}

        <ContextMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <Button
            ref={menuBtnRef}
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="View actions"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(true);
            }}
            className="text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] focus-visible:bg-[var(--sat-surface-3)]"
          >
            <Icon name="dots-vertical" size={14} />
          </Button>
          {menuOpen && (
            <ContextMenuContent
              anchor={menuBtnRef.current ?? undefined}
              side="bottom"
              align="end"
              className="p-1"
            >
              {canRename && (
                <ContextMenuItem
                  onClick={() => {
                    useRenameSignalStore.getState().request(leaf.id);
                    setMenuOpen(false);
                  }}
                >
                  <span className="inline-flex min-w-4 items-center justify-center">
                    <Icon name="pencil" size={14} />
                  </span>
                  Rename note
                </ContextMenuItem>
              )}

              <ContextMenuItem
                onClick={() => {
                  leaf.togglePinned();
                  setMenuOpen(false);
                }}
              >
                <span className="inline-flex min-w-4 items-center justify-center">
                  <Icon name="pin" size={14} />
                </span>
                {isPinned ? "Unpin" : "Pin tab"}
              </ContextMenuItem>

              {canRename && tab.path && (
                <>
                  <ContextMenuSeparator />
                  <ContextMenuItem onClick={() => copyText(tab.path)}>
                    <span className="inline-flex min-w-4 items-center justify-center">
                      <Icon name="copy" size={14} />
                    </span>
                    Copy path
                  </ContextMenuItem>
                  <ContextMenuItem
                    onClick={() => copyText(`[${displayTitle}](${tab.path})`)}
                  >
                    <span className="inline-flex min-w-4 items-center justify-center">
                      <Icon name="link" size={14} />
                    </span>
                    Copy link
                  </ContextMenuItem>
                </>
              )}

              <ContextMenuSeparator />
              <ContextMenuItem
                onClick={() => {
                  workspace.closeLeaf(leaf);
                  setMenuOpen(false);
                }}
              >
                <span className="inline-flex min-w-4 items-center justify-center">
                  <Icon name="x" size={14} />
                </span>
                Close tab
              </ContextMenuItem>
              {hasMultiplePanes && (
                <ContextMenuItem
                  onClick={() => {
                    const pane = tabsOfLeaf(leaf);
                    if (pane) {
                      for (const candidate of pane.leaves.slice()) {
                        workspace.closeLeaf(candidate);
                      }
                    }
                    setMenuOpen(false);
                  }}
                >
                  <span className="inline-flex min-w-4 items-center justify-center">
                    <Icon name="x" size={14} />
                  </span>
                  Close split pane
                </ContextMenuItem>
              )}
            </ContextMenuContent>
          )}
        </ContextMenu>
      </div>
    </div>
  );
}
