import {
  IconCopy,
  IconChevronLeft,
  IconChevronRight,
  IconDotsVertical,
  IconLink,
  IconPencil,
  IconPin,
  IconX,
} from "@tabler/icons-react";
import { commandService } from "@workspace/commands";
import { getVaultRelativePath, segmentsOf, stemOf } from "@workspace/ui";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@workspace/ui/components/ui/tooltip";
import { BookOpenIcon, PenLineIcon } from "@workspace/ui/components/icons";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from "@workspace/ui/components/ui/context-menu";
import { cn } from "@workspace/ui/lib/utils";
import {
  leafRegistry,
  type LeafTabInfo,
  type RenameResult,
} from "@workspace/views";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRenameSignalStore } from "../features/editor";
import { collectLeaves, findLeafByTab, useTabsStore } from "../features/tabs";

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
  vaultPath,
  canRename,
  canToggleMode = true,
  renameNote,
}: {
  tab: LeafTabInfo;
  vaultPath: string | null;
  canRename: boolean;
  canToggleMode?: boolean;
  renameNote?: (
    tab: { id: string; path: string },
    newName: string,
  ) => Promise<RenameResult>;
}) {
  const [open, setOpen] = useState(false);
  const [backMenuOpen, setBackMenuOpen] = useState(false);
  const [forwardMenuOpen, setForwardMenuOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const backBtnRef = useRef<HTMLButtonElement>(null);
  const forwardBtnRef = useRef<HTMLButtonElement>(null);

  // Pin & history state read reactively so header buttons update with store changes
  const isPinned = useTabsStore((s) => s.tabs[tab.id]?.isPinned ?? false);
  const viewMode = useTabsStore((s) => s.tabs[tab.id]?.viewMode ?? "edit");
  const liveTab = useTabsStore((s) => s.tabs[tab.id]);
  const hasMultiplePanes = useTabsStore(
    (s) => collectLeaves(s.root).length > 1,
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

  // stemOf hides the full storage extension (`.md`, `.excalidraw.md`,
  // `.excalidraw`, `.canvas`) — a drawing shows its base name only.
  const titleParts = (() => {
    if (tab.path === "view://graph") return ["Graph view"];
    if (tab.path.startsWith("view://")) {
      const leafType = tab.path.slice("view://".length);
      const reg = leafRegistry.get(leafType);
      return [reg?.name ?? tab.title ?? leafType];
    }
    const relative = getVaultRelativePath(vaultPath, tab.path);
    return segmentsOf(relative);
  })();
  const lastPart = titleParts[titleParts.length - 1] ?? "";
  const nameStem = stemOf(lastPart) || lastPart;
  const displayTitle =
    titleParts.length >= 2
      ? `${titleParts[titleParts.length - 2]} / ${nameStem}`
      : nameStem;
  const relativePath = getVaultRelativePath(vaultPath, tab.path);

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

  // Inline title rename for file-backed leaves. Shell gates canRename (off
  // for graph + markdown — markdown owns its InlineTitle, so one F2 never
  // opens two editors). Commit mirrors InlineTitle: Enter commits, Esc
  // cancels, blur commits when changed.
  const headerEdits = canRename && !!renameNote;
  const [mode, setMode] = useState<"display" | "edit">("display");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const sourceStemRef = useRef("");
  const lastAutoEditId = useRef<string | null>(null);

  const startEdit = (stem: string) => {
    sourceStemRef.current = stem;
    setValue(stem);
    setError(null);
    setMode("edit");
  };

  // Creation-time rename intent, once per tab id.
  useEffect(() => {
    if (!headerEdits) return;
    if (tab.renameOnOpen && lastAutoEditId.current !== tab.id) {
      lastAutoEditId.current = tab.id;
      startEdit(nameStem);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id, headerEdits]);

  // External rename intent (F2 / ⋮ menu) — a fresh signal has a higher seq
  // than the one observed at mount, so tab switches never re-enter edit mode.
  const mountedEpochRef = useRef(
    useRenameSignalStore.getState().tabId === tab.id
      ? useRenameSignalStore.getState().seq
      : 0,
  );
  const renameEpoch = useRenameSignalStore((s) =>
    s.tabId === tab.id ? s.seq : 0,
  );
  useEffect(() => {
    if (!headerEdits) return;
    if (renameEpoch > mountedEpochRef.current) {
      mountedEpochRef.current = renameEpoch;
      startEdit(nameStem);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renameEpoch, headerEdits]);

  // Select-all whenever the input enters edit mode.
  useLayoutEffect(() => {
    if (mode === "edit" && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [mode]);

  const exitEdit = () => {
    setMode("display");
    setError(null);
  };

  const commit = async () => {
    if (pending || !renameNote) return;
    const next = value.trim();
    if (!next) {
      setError("name cannot be empty");
      inputRef.current?.select();
      return;
    }
    if (next === sourceStemRef.current) {
      exitEdit();
      return;
    }
    setPending(true);
    const result = await renameNote({ id: tab.id, path: tab.path }, next);
    setPending(false);
    if (result.ok) {
      sourceStemRef.current = next;
      exitEdit();
    } else {
      setError(result.error);
      inputRef.current?.select();
    }
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void commit();
    } else if (e.key === "Escape") {
      exitEdit();
    }
  };
  const handleTitleBlur = () => {
    if (pending || mode !== "edit") return;
    const next = value.trim();
    if (!next || next === sourceStemRef.current) {
      exitEdit();
      return;
    }
    void commit();
  };
  return (
    <div className="relative flex h-8 shrink-0 items-center gap-2 bg-[var(--sat-surface-1)] px-2">
      <div className="flex items-center gap-1">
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
                  <IconChevronLeft size={14} />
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
                  <span className="font-medium text-xs truncate max-w-full">
                    {entry.title}
                  </span>
                  <span className="text-[10px] text-[var(--sat-text-muted)] truncate max-w-full">
                    {getVaultRelativePath(vaultPath, entry.path)}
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
                  <IconChevronRight size={14} />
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
                  <span className="font-medium text-xs truncate max-w-full">
                    {entry.title}
                  </span>
                  <span className="text-[10px] text-[var(--sat-text-muted)] truncate max-w-full">
                    {getVaultRelativePath(vaultPath, entry.path)}
                  </span>
                </ContextMenuItem>
              ))}
            </ContextMenuContent>
          )}
        </ContextMenu>
      </div>

      <div className="absolute left-1/2 flex max-w-[42vw] -translate-x-1/2 items-center justify-center">
        {mode === "edit" && headerEdits ? (
          <div className="flex max-w-full flex-col items-center">
            <Input
              ref={inputRef}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
              onKeyDown={handleTitleKeyDown}
              onBlur={handleTitleBlur}
              disabled={pending}
              spellCheck={false}
              aria-label="Note title"
              className="h-6 max-w-[40vw] bg-transparent px-1 py-0 text-center text-sm font-medium"
            />
            {error && (
              <div className="pt-0.5 text-center text-xs text-[var(--sat-state-danger,var(--sat-accent-primary))]">
                {error}
              </div>
            )}
          </div>
        ) : headerEdits ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => startEdit(nameStem)}
            title="Click to rename"
            aria-label={`Rename ${displayTitle}`}
            className="h-auto max-w-full cursor-text truncate border-none bg-transparent p-0 text-sm font-medium text-[var(--sat-text-primary)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
          >
            <span className="truncate">{displayTitle}</span>
          </Button>
        ) : (
          <span className="pointer-events-none truncate text-sm font-medium text-[var(--sat-text-primary)]">
            {displayTitle}
          </span>
        )}
      </div>

      <div className="ml-auto flex items-center gap-1">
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
            <IconDotsVertical size={14} />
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
                    <IconPencil size={14} />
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
                  <IconPin size={14} />
                </span>
                {isPinned ? "Unpin" : "Pin tab"}
              </ContextMenuItem>

              {canRename && (
                <>
                  <ContextMenuSeparator />
                  <ContextMenuItem onClick={() => copyText(tab.path)}>
                    <span className="inline-flex min-w-4 items-center justify-center">
                      <IconCopy size={14} />
                    </span>
                    Copy path
                  </ContextMenuItem>
                  <ContextMenuItem
                    onClick={() =>
                      copyText(`[${displayTitle}](${relativePath})`)
                    }
                  >
                    <span className="inline-flex min-w-4 items-center justify-center">
                      <IconLink size={14} />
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
                  <IconX size={14} />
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
                    <IconX size={14} />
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
