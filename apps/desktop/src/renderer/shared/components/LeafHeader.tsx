import { commandService } from "@workspace/commands";
import { segmentsOf, stemOf } from "@workspace/ui";
import { folderPathFromUri, isFolderUri } from "@workspace/utils";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@workspace/ui/components/ui/tooltip";
import { Icon, BookOpenIcon, PenLineIcon } from "@workspace/ui/components/icons";
import { ViewHeader } from "@workspace/ui/components/view-header";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from "@workspace/ui/components/ui/context-menu";
import { cn } from "@workspace/ui/lib/utils";
import {
  viewRegistry,
  type ViewTabInfo,
  type RenameResult,
} from "@workspace/views";
import { LeafHeaderTitle } from "./LeafHeaderTitle";
import { useCallback, useMemo, useRef, useState } from "react";
import { useRenameSignalStore } from "../../features/editor";
import { findLeaf, findLeafByTab, useProjectedTab, useTabsStore, type TabId } from "../../features/tabs";
/**
 * Per-leaf chrome row above the leaf content — the ⋮ overflow menu every
 * workbench pane gets (Obsidian's tab header actions). Generic by design:
 * it reads no leaf internals, only the structural tab record, so it works
 * for markdown, canvas, drawing, kanban, and graph leaves.
 *
 * The centered title is the rename surface for file-backed leaves (Obsidian
 * parity: click title or F2 → edit, Enter commits, Esc cancels). Markdown
 * leaves keep their own InlineTitle too; the F2 signal is shared, and the
 * markdown leaf owns it — this header stays display-only for markdown so a
 * single F2 never opens two editors.
 *
 * This chrome is separate from the editor scroll container, so its
 * re-renders and clicks never touch the typing hot path.
 */
export function LeafHeader({
  tab,
  canRename,
  canToggleMode = true,
  renameNote,
  onRevealFolder,
}: {
  tab: ViewTabInfo;
  canRename: boolean;
  canToggleMode?: boolean;
  renameNote?: (
    tab: { id: string; path: string },
    newName: string,
  ) => Promise<RenameResult>;
  onRevealFolder?: (relPath: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [backMenuOpen, setBackMenuOpen] = useState(false);
  const [forwardMenuOpen, setForwardMenuOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const backBtnRef = useRef<HTMLButtonElement>(null);
  const forwardBtnRef = useRef<HTMLButtonElement>(null);

  // Pin, viewMode & history state read reactively from the live tab (ADR-088)
  const liveTab = useProjectedTab(tab.id as TabId);
  const isPinned = liveTab?.isPinned ?? false;
  const viewMode = liveTab?.viewMode ?? "edit";
  const clearRenameOnOpen = useTabsStore((s) => s.clearRenameOnOpen);
  const isActive = useTabsStore(
    useCallback(
      (s) => findLeaf(s.root, s.activePaneId)?.tabGroup.activeTabId === tab.id,
      [tab.id],
    ),
  );
  const hasMultiplePanes = useTabsStore(
    (s) => (s.root.type === "split" ? s.root.children.length > 1 : false),
  );

  const history = liveTab?.history ?? [];
  const historyIndex = liveTab?.historyIndex ?? 0;
  const canGoBack = historyIndex > 0;
  const canGoForward = historyIndex < history.length - 1;

  const previousEntries = history
    .slice(0, historyIndex)
    .map((entry, idx) => ({ entry, actualIndex: idx }))
    .reverse();

  const forwardEntries = history
    .slice(historyIndex + 1)
    .map((entry, idx) => ({ entry, actualIndex: historyIndex + 1 + idx }));

  // Parse breadcrumbs (parent folders) and note name stem
  const { breadcrumbs, nameStem, displayTitle } = useMemo(() => {
    if (tab.path === "view://graph") {
      return { breadcrumbs: [], nameStem: "Graph view", displayTitle: "Graph view" };
    }
    if (tab.path.startsWith("view://")) {
      const viewType = tab.path.slice("view://".length);
      const reg = viewRegistry.get(viewType);
      const name = reg?.name ?? tab.title ?? viewType;
      return { breadcrumbs: [], nameStem: name, displayTitle: name };
    }
    if (isFolderUri(tab.path)) {
      const segments = segmentsOf(folderPathFromUri(tab.path));
      if (segments.length === 0) {
        return { breadcrumbs: [], nameStem: "Vault", displayTitle: "Vault" };
      }
      const folderSegments = segments.slice(0, -1);
      const crumbs = folderSegments.map((seg, idx) => ({
        name: seg,
        path: folderSegments.slice(0, idx + 1).join("/"),
      }));
      const folderName = segments[segments.length - 1] ?? "";
      return {
        breadcrumbs: crumbs,
        nameStem: folderName,
        displayTitle: segments.join(" / "),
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
  }, [tab.path, tab.title]);
  const close = () => setOpen(false);

  const copyText = (text: string) => {
    void navigator.clipboard?.writeText(text);
    close();
  };

  const handleModeClick = () => {
    commandService.execute("editor:toggle-view-mode");
  };

  const handleBackClick = () => {
    if (canGoBack) {
      useTabsStore.getState().navigateBack(tab.id);
    }
  };

  const handleForwardClick = () => {
    if (canGoForward) {
      useTabsStore.getState().navigateForward(tab.id);
    }
  };

  return (
    <ViewHeader>
      <div className="flex shrink-0 items-center gap-1">
        <ContextMenu open={backMenuOpen} onOpenChange={setBackMenuOpen}>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  ref={backBtnRef}
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Back"
                  disabled={!canGoBack}
                  onClick={handleBackClick}
                  onContextMenu={(e) => {
                    if (previousEntries.length > 0) {
                      e.preventDefault();
                      e.stopPropagation();
                      setBackMenuOpen(true);
                    }
                  }}
                  className={cn(
                    "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
                    !canGoBack && "opacity-40 pointer-events-none",
                  )}
                >
                  <Icon name="chevron-left" size={14} />
                </Button>
              }
            />
            <TooltipContent side="bottom">
              <span>
                {canGoBack
                  ? `Back (${history[historyIndex - 1]?.title ?? "Previous note"})`
                  : "Back"}
              </span>
            </TooltipContent>
          </Tooltip>
          {backMenuOpen && (
            <ContextMenuContent
              anchor={backBtnRef.current ?? undefined}
              side="bottom"
              align="start"
              className="p-1 max-w-xs"
            >
              {previousEntries.map(({ entry, actualIndex }) => (
                <ContextMenuItem
                  key={`${entry.path}-${actualIndex}`}
                  onClick={() => {
                    useTabsStore
                      .getState()
                      .navigateToHistoryIndex(tab.id, actualIndex);
                    setBackMenuOpen(false);
                  }}
                  className="flex flex-col items-start gap-0.5"
                >
                  <span className="font-medium sat-type-compact truncate max-w-full">
                    {entry.title}
                  </span>
                  <span className="sat-type-micro text-[var(--sat-text-muted)] truncate max-w-full">
                    {entry.path}
                  </span>
                </ContextMenuItem>
              ))}
            </ContextMenuContent>
          )}
        </ContextMenu>
        <ContextMenu open={forwardMenuOpen} onOpenChange={setForwardMenuOpen}>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  ref={forwardBtnRef}
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Forward"
                  disabled={!canGoForward}
                  onClick={handleForwardClick}
                  onContextMenu={(e) => {
                    if (forwardEntries.length > 0) {
                      e.preventDefault();
                      e.stopPropagation();
                      setForwardMenuOpen(true);
                    }
                  }}
                  className={cn(
                    "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
                    !canGoForward && "opacity-40 pointer-events-none",
                  )}
                >
                  <Icon name="chevron-right" size={14} />
                </Button>
              }
            />
            <TooltipContent side="bottom">
              <span>
                {canGoForward
                  ? `Forward (${history[historyIndex + 1]?.title ?? "Next note"})`
                  : "Forward"}
              </span>
            </TooltipContent>
          </Tooltip>
          {forwardMenuOpen && (
            <ContextMenuContent
              anchor={forwardBtnRef.current ?? undefined}
              side="bottom"
              align="start"
              className="p-1 max-w-xs"
            >
              {forwardEntries.map(({ entry, actualIndex }) => (
                <ContextMenuItem
                  key={`${entry.path}-${actualIndex}`}
                  onClick={() => {
                    useTabsStore
                      .getState()
                      .navigateToHistoryIndex(tab.id, actualIndex);
                    setForwardMenuOpen(false);
                  }}
                  className="flex flex-col items-start gap-0.5"
                >
                  <span className="font-medium sat-type-compact truncate max-w-full">
                    {entry.title}
                  </span>
                  <span className="sat-type-micro text-[var(--sat-text-muted)] truncate max-w-full">
                    {entry.path}
                  </span>
                </ContextMenuItem>
              ))}
            </ContextMenuContent>
          )}
        </ContextMenu>
      </div>

      <div
        data-basalt-leaf-title-row=""
        className="relative flex min-w-0 flex-1 items-center overflow-hidden"
      >
        <LeafHeaderTitle
          tab={tab}
          breadcrumbs={breadcrumbs}
          nameStem={nameStem}
          displayTitle={displayTitle}
          canEdit={canRename && !!renameNote}
          isActive={isActive}
          renameNote={renameNote}
          onRevealFolder={onRevealFolder}
          onConsumeRenameOnOpen={clearRenameOnOpen}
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
                  aria-label={
                    viewMode === "reading" ? "Edit note" : "Reading view"
                  }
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

        <ContextMenu open={open} onOpenChange={setOpen}>
          <Button
            ref={buttonRef}
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="View actions"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(true);
            }}
            className="text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] focus-visible:bg-[var(--sat-surface-3)]"
          >
            <Icon name="dots-vertical" size={14} />
          </Button>
          {open && (
            <ContextMenuContent
              anchor={buttonRef.current ?? undefined}
              side="bottom"
              align="end"
              className="p-1"
            >
              {canRename && (
                <ContextMenuItem
                  onClick={() => {
                    useRenameSignalStore.getState().request(tab.id);
                    close();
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
                  useTabsStore.getState().togglePinTab(tab.id);
                  close();
                }}
              >
                <span className="inline-flex min-w-4 items-center justify-center">
                  <Icon name="pin" size={14} />
                </span>
                {isPinned ? "Unpin" : "Pin tab"}
              </ContextMenuItem>

              {canRename && (
                <>
                  <ContextMenuSeparator />
                  <ContextMenuItem onClick={() => copyText(tab.path)}>
                    <span className="inline-flex min-w-4 items-center justify-center">
                      <Icon name="copy" size={14} />
                    </span>
                    Copy path
                  </ContextMenuItem>
                  <ContextMenuItem
                    onClick={() =>
                      copyText(`[${displayTitle}](${tab.path})`)
                    }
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
                  useTabsStore.getState().closeTab(tab.id, { force: true });
                  close();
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
                    const leaf = findLeafByTab(
                      useTabsStore.getState().root,
                      tab.id,
                    );
                    if (leaf) {
                      useTabsStore.getState().closePane(leaf.id);
                    }
                    close();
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
    </ViewHeader>
  );
}
