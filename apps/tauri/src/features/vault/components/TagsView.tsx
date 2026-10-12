import { useVirtualizer } from "@tanstack/react-virtual";
import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useRef, useState, type FC } from "react";
import {
  IconTag,
  IconSearch,
  IconX,
  IconPencil,
  IconTrash,
} from "@tabler/icons-react";
import type { TagEntry } from "../types";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
} from "@workspace/ui/components/ui/context-menu";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";

interface TagsViewProps {
  /** Click a tag — opens search with `tag:<tag>`. */
  onOpenTag: (tag: string) => void;
}

/**
 * Right-dock Tags pane. Loads `get_tag_counts` (vault tags + per-tag note
 * counts, frontmatter and body) and renders a virtualized list sorted by
 * count descending, matching Obsidian's tag pane tree-item styling.
 * Provides context-menu actions for tag renaming (with merge confirmation)
 * and deletion.
 */
export const TagsView: FC<TagsViewProps> = ({ onOpenTag }) => {
  const parentRef = useRef<HTMLDivElement>(null);
  const [tags, setTags] = useState<TagEntry[] | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [renamingTag, setRenamingTag] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [clashModal, setClashModal] = useState<{
    source: string;
    target: string;
  } | null>(null);
  const [deletingTag, setDeletingTag] = useState<string | null>(null);
  const [isOperating, setIsOperating] = useState(false);

  const refreshTags = useCallback(async () => {
    try {
      const rows = await invoke<TagEntry[]>("get_tag_counts");
      setTags(rows);
    } catch (err) {
      console.error("[tags] get_tag_counts failed:", err);
      setError("Could not load tags.");
    }
  }, []);

  useEffect(() => {
    void refreshTags();
  }, [refreshTags]);

  const handleStartRename = (tag: string) => {
    setRenamingTag(tag);
    setRenameValue(tag);
  };

  const handleCommitRename = async () => {
    if (!renamingTag) return;
    const clean = renameValue.trim().replace(/^#+/, "");
    if (!clean || clean === renamingTag) {
      setRenamingTag(null);
      return;
    }
    // Clash check (willMergeTags rule): renaming onto an existing tag
    // requires explicit confirmation before merging.
    const clash = tags?.find(
      (t) =>
        t.tag.toLowerCase() === clean.toLowerCase() && t.tag !== renamingTag,
    );
    if (clash) {
      setClashModal({ source: renamingTag, target: clash.tag });
      setRenamingTag(null);
      return;
    }

    setIsOperating(true);
    try {
      await invoke("tag_rename", { oldTag: renamingTag, newTag: clean });
      await refreshTags();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsOperating(false);
      setRenamingTag(null);
    }
  };

  const handleConfirmMerge = async () => {
    if (!clashModal) return;
    setIsOperating(true);
    try {
      await invoke("tag_rename", {
        oldTag: clashModal.source,
        newTag: clashModal.target,
      });
      await refreshTags();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsOperating(false);
      setClashModal(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingTag) return;
    setIsOperating(true);
    try {
      await invoke("tag_delete", { tag: deletingTag });
      await refreshTags();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsOperating(false);
      setDeletingTag(null);
    }
  };

  const filteredTags = useMemo(() => {
    if (!tags) return null;
    const q = filter.trim().toLowerCase();
    return q ? tags.filter((t) => t.tag.toLowerCase().includes(q)) : tags;
  }, [tags, filter]);

  const rowVirtualizer = useVirtualizer({
    count: filteredTags?.length ?? 0,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 10,
    paddingStart: 4,
    paddingEnd: 4,
  });

  const title = useMemo(
    () => (tags ? `${tags.length} tags` : undefined),
    [tags],
  );

  return (
    <div className="flex flex-col h-full bg-[var(--sat-surface-2)] overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-[var(--sat-layout-border)] shrink-0">
        <IconTag
          size={13}
          stroke={1.6}
          className="text-[var(--sat-text-muted)] shrink-0"
        />
        <span className="text-xs font-semibold text-[var(--sat-text-primary)] uppercase tracking-wide">
          Tags
        </span>
        {title && (
          <span className="ml-auto text-xs text-[var(--sat-text-muted)] tabular-nums">
            {title}
          </span>
        )}
      </div>

      {/* Search filter input (Obsidian parity) */}
      {tags && tags.length > 1 && (
        <div className="px-2 pt-1.5 pb-1 shrink-0">
          <div className="relative flex items-center">
            <IconSearch
              size={12}
              className="pointer-events-none absolute left-2 text-[var(--sat-text-muted)]"
            />
            <Input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter tags…"
              aria-label="Filter tags"
              className="h-7 w-full rounded bg-[var(--sat-surface-1)] pl-6 pr-6 text-xs text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] border border-[var(--sat-layout-border)] focus:outline-hidden focus:border-[var(--sat-accent-primary)]"
            />
            {filter && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setFilter("")}
                aria-label="Clear filter"
                className="absolute right-1 size-5 rounded-full text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]"
              >
                <IconX size={11} />
              </Button>
            )}
          </div>
        </div>
      )}

      {/* List */}
      <div ref={parentRef} className="flex-1 overflow-auto px-1 py-1">
        {error ? (
          <p className="px-4 py-3 text-xs text-[var(--sat-state-danger)]">
            {error}
          </p>
        ) : tags === null ? (
          <p className="px-4 py-3 text-xs text-[var(--sat-text-muted)]">
            Loading…
          </p>
        ) : tags.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 px-4">
            <p className="text-xs text-[var(--sat-text-muted)] text-center">
              No tags yet. Tag a note with{" "}
              <code className="text-[var(--sat-text-secondary)]">#tag</code>.
            </p>
          </div>
        ) : filteredTags && filteredTags.length === 0 ? (
          <p className="px-4 py-3 text-xs text-[var(--sat-text-muted)]">
            No matches for “{filter}”.
          </p>
        ) : (
          <div
            style={{
              height: rowVirtualizer.getTotalSize(),
              position: "relative",
            }}
          >
            {rowVirtualizer.getVirtualItems().map((vItem) => {
              const entry = filteredTags![vItem.index];
              const isRenaming = renamingTag === entry.tag;

              return (
                <div
                  key={entry.tag}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${vItem.start}px)`,
                  }}
                >
                  {isRenaming ? (
                    <div className="flex items-center px-1 py-0.5 h-7">
                      <Input
                        type="text"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleCommitRename();
                          if (e.key === "Escape") setRenamingTag(null);
                        }}
                        onBlur={() => void handleCommitRename()}
                        ref={(el) => el?.focus()}
                        aria-label="Rename tag"
                        className="h-6 w-full text-xs px-1.5 py-0 bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)] focus:border-[var(--sat-accent-primary)]"
                      />
                    </div>
                  ) : (
                    <ContextMenu>
                      <ContextMenuTrigger className="w-full block">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => onOpenTag(entry.tag)}
                          title={`Show notes tagged #${entry.tag}`}
                          className="group flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-xs font-normal text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] h-7"
                        >
                          <span className="truncate">#{entry.tag}</span>
                          <span className="ml-auto shrink-0 text-[11px] tabular-nums text-[var(--sat-text-muted)] group-hover:text-[var(--sat-text-secondary)]">
                            {entry.count}
                          </span>
                        </Button>
                      </ContextMenuTrigger>
                      <ContextMenuContent className="w-36 text-xs bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)]">
                        <ContextMenuItem
                          onClick={() => handleStartRename(entry.tag)}
                          className="flex items-center gap-2 text-xs text-[var(--sat-text-primary)]"
                        >
                          <IconPencil size={13} />
                          <span>Rename Tag</span>
                        </ContextMenuItem>
                        <ContextMenuItem
                          onClick={() => setDeletingTag(entry.tag)}
                          className="flex items-center gap-2 text-xs text-[var(--sat-state-danger)] focus:text-[var(--sat-state-danger)]"
                        >
                          <IconTrash size={13} />
                          <span>Delete Tag</span>
                        </ContextMenuItem>
                      </ContextMenuContent>
                    </ContextMenu>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {clashModal && (
        <ConfirmDialog
          open={Boolean(clashModal)}
          onOpenChange={(open) => !open && setClashModal(null)}
          title="Merge tags"
          description={`Tag #${clashModal.target} already exists. Renaming #${clashModal.source} to #${clashModal.target} will merge all notes carrying both tags. Do you want to continue?`}
          confirmLabel="Merge"
          isLoading={isOperating}
          onConfirm={handleConfirmMerge}
        />
      )}

      {deletingTag && (
        <ConfirmDialog
          open={Boolean(deletingTag)}
          onOpenChange={(open) => !open && setDeletingTag(null)}
          title={`Delete #${deletingTag}?`}
          description={`Are you sure you want to delete #${deletingTag}? It will be removed from all notes across the vault.`}
          confirmLabel="Delete"
          variant="destructive"
          isLoading={isOperating}
          onConfirm={handleConfirmDelete}
        />
      )}
    </div>
  );
};
