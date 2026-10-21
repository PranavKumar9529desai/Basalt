import { useVirtualizer } from "@tanstack/react-virtual";
import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useRef, useState, type FC } from "react";
import {
  IconArrowsSort,
  IconChevronRight,
  IconFold,
  IconFoldDown,
  IconListTree,
  IconPencil,
  IconSearch,
  IconTag,
  IconTrash,
  IconX,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { cn } from "@workspace/ui/lib/utils";

interface TagsViewProps {
  /** Click a tag — opens search with `tag:<tag>`. */
  onOpenTag: (tag: string) => void;
}

interface TagNode {
  /** Full tag path, e.g. `dsa/array`. */
  full: string;
  /** Leaf segment shown when nested, e.g. `array`. */
  leaf: string;
  /** Summed count of this node + all descendants. */
  count: number;
  /** Direct tag hit (exact tag exists), else pure parent folder. */
  entry: TagEntry | null;
  children: TagNode[];
}

function buildTagTree(
  tags: TagEntry[],
  sortOrder: "count-desc" | "count-asc" | "name-asc" | "name-desc" = "count-desc",
): TagNode[] {
  const compare = (a: TagNode, b: TagNode) => {
    if (sortOrder === "count-desc") return b.count - a.count || a.leaf.localeCompare(b.leaf);
    if (sortOrder === "count-asc") return a.count - b.count || a.leaf.localeCompare(b.leaf);
    const order = a.leaf.localeCompare(b.leaf);
    return sortOrder === "name-asc" ? order : -order;
  };
  const roots = new Map<string, TagNode>();
  const byPath = new Map<string, TagNode>();
  const getOrCreate = (full: string, leaf: string): TagNode => {
    const hit = byPath.get(full);
    if (hit) return hit;
    const node: TagNode = { full, leaf, count: 0, entry: null, children: [] };
    byPath.set(full, node);
    const slash = full.lastIndexOf("/");
    if (slash === -1) {
      roots.set(full, node);
    } else {
      const parentPath = full.slice(0, slash);
      const parent = getOrCreate(
        parentPath,
        parentPath.slice(parentPath.lastIndexOf("/") + 1),
      );
      if (!parent.children.some((child) => child.full === node.full)) {
        parent.children.push(node);
      }
    }
    return node;
  };
  for (const entry of tags) {
    const node = getOrCreate(entry.tag, entry.tag.split("/").pop() ?? entry.tag);
    node.entry = entry;
  }
  const aggregate = (node: TagNode): number => {
    let total = node.entry?.count ?? 0;
    for (const child of node.children) total += aggregate(child);
    node.count = total;
    node.children.sort(compare);
    return total;
  };
  const out = [...roots.values()];
  for (const root of out) aggregate(root);
  out.sort(compare);
  return out;
}

interface FlatRow {
  node: TagNode;
  depth: number;
  collapsible: boolean;
  collapsed: boolean;
}

function flattenTree(roots: TagNode[], collapsed: Set<string>, filter: string): FlatRow[] {
  const rows: FlatRow[] = [];
  const walk = (node: TagNode, depth: number) => {
    const isCollapsed = collapsed.has(node.full);
    const collapsible = node.children.length > 0;
    rows.push({ node, depth, collapsible, collapsed: isCollapsed });
    if (collapsible && !isCollapsed && !filter) {
      for (const child of node.children) walk(child, depth + 1);
    }
    // While filtering, flatten: matches already include descendants.
    if (filter) {
      for (const child of node.children) walk(child, depth + 1);
    }
  };
  for (const root of roots) walk(root, 0);
  return rows;
}

/**
 * Right-dock Tags pane. Loads `get_tag_counts` (vault tags + per-tag note
 * counts, frontmatter and body) and renders them as nav tree-item rows —
 * the same row primitive as the file tree (indentation guides, flair
 * counts, hover/active tokens). Slash-nested tags (`dsa/array`) collapse
 * under their parent, matching Obsidian's tag pane. Filter input and
 * rename/merge/delete ops are Basalt additions on top.
 */
export const TagsView: FC<TagsViewProps> = ({ onOpenTag }) => {
  const parentRef = useRef<HTMLDivElement>(null);
  const [tags, setTags] = useState<TagEntry[] | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [sortOrder, setSortOrder] = useState<
    "count-desc" | "count-asc" | "name-asc" | "name-desc"
  >("count-desc");
  const [showNested, setShowNested] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);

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

  const sortedTags = useMemo(() => {
    if (!tags) return [];
    return [...tags].sort((a, b) => {
      if (sortOrder === "count-desc") return b.count - a.count || a.tag.localeCompare(b.tag);
      if (sortOrder === "count-asc") return a.count - b.count || a.tag.localeCompare(b.tag);
      const order = a.tag.localeCompare(b.tag);
      return sortOrder === "name-asc" ? order : -order;
    });
  }, [tags, sortOrder]);
  const roots = useMemo(() => buildTagTree(sortedTags, sortOrder), [sortedTags, sortOrder]);

  const q = filter.trim().toLowerCase();
  const visibleRoots = useMemo(() => {
    if (!q) return roots;
    const matches = sortedTags.filter((t) => t.tag.toLowerCase().includes(q));
    return buildTagTree(matches, sortOrder);
  }, [roots, sortedTags, sortOrder, q]);
  const rows = useMemo(() => {
    if (showNested) return flattenTree(visibleRoots, collapsed, q);
    const matchingTags = sortedTags.filter((t) => !q || t.tag.toLowerCase().includes(q));
    return matchingTags.map((entry) => ({
      node: {
        full: entry.tag,
        leaf: entry.tag,
        count: entry.count,
        entry,
        children: [],
      },
      depth: 0,
      collapsible: false,
      collapsed: false,
    }));
  }, [showNested, visibleRoots, collapsed, q, sortedTags]);

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 26,
    overscan: 10,
    paddingStart: 4,
    paddingEnd: 8,
  });

  const toggleCollapse = (full: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(full)) next.delete(full);
      else next.add(full);
      return next;
    });
  };
  const expandableTags: string[] = [];
  const collectExpandable = (nodes: TagNode[]) => {
    for (const node of nodes) {
      if (node.children.length) {
        expandableTags.push(node.full);
        collectExpandable(node.children);
      }
    }
  };
  collectExpandable(roots);
  const expandLabel = expandableTags.some((id) => !collapsed.has(id))
    ? "Collapse all"
    : "Expand all";

  return (
    <div className="flex flex-col h-full bg-[var(--sat-surface-2)] overflow-hidden">
      <div className="flex items-center justify-center gap-1 px-3 pt-2 shrink-0">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Change sort order" title="Change sort order">
                <IconArrowsSort size={16} stroke={1.5} />
              </Button>
            }
          />
          <DropdownMenuContent align="center" side="bottom">
            <DropdownMenuRadioGroup
              value={sortOrder}
              onValueChange={(value) => setSortOrder(value as typeof sortOrder)}
            >
              <DropdownMenuRadioItem value="count-desc">Count (high to low)</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="count-asc">Count (low to high)</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="name-asc">Name (A to Z)</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="name-desc">Name (Z to A)</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={showNested ? "Hide nested tags" : "Show nested tags"}
          title={showNested ? "Hide nested tags" : "Show nested tags"}
          onClick={() => setShowNested((value) => !value)}
          className={cn(showNested && "bg-[var(--sat-surface-3)] text-[var(--sat-accent-primary)]")}
        >
          <IconListTree size={16} stroke={1.5} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={expandLabel}
          title={expandLabel}
          onClick={() => {
            if (expandLabel === "Collapse all") setCollapsed(new Set(expandableTags));
            else setCollapsed(new Set());
          }}
        >
          {expandLabel === "Collapse all"
            ? <IconFold size={16} stroke={1.5} />
            : <IconFoldDown size={16} stroke={1.5} />}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={searchOpen ? "Close tag search" : "Search tags"}
          title={searchOpen ? "Close tag search" : "Search tags"}
          onClick={() => {
            setSearchOpen((open) => !open);
            setFilter("");
          }}
          className={cn(searchOpen && "bg-[var(--sat-surface-3)] text-[var(--sat-accent-primary)]")}
        >
          <IconSearch size={16} stroke={1.5} />
        </Button>
      </div>
      {/* Filter input — Basalt addition (Obsidian has none, but it earns its
          keep on large vaults); no in-pane "Tags" header, the dock strip
          already labels the view. */}
      {searchOpen && tags && tags.length > 0 && (
        <div className="px-3 pt-3 pb-1 shrink-0">
          <div className="relative flex items-center">
            <IconSearch
              size={12}
              className="pointer-events-none absolute left-2 text-[var(--sat-text-muted)]"
            />
            <Input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search tags…"
              aria-label="Search tags"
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

      {/* Tag tree */}
      <div ref={parentRef} className="flex-1 overflow-auto px-3 py-2">
        {error ? (
          <p className="px-1 py-3 text-xs text-[var(--sat-state-danger)]">
            {error}
          </p>
        ) : tags === null ? (
          <p className="px-1 py-3 text-xs text-[var(--sat-text-muted)]">
            Loading…
          </p>
        ) : tags.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 px-4">
            <p className="text-xs text-[var(--sat-text-muted)] text-center">
              No tags yet. Tag a note with{" "}
              <code className="text-[var(--sat-text-secondary)]">#tag</code>.
            </p>
          </div>
        ) : rows.length === 0 ? (
          <p className="px-1 py-3 text-xs text-[var(--sat-text-muted)]">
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
              const row = rows[vItem.index];
              const { node, depth, collapsible, collapsed: isCollapsed } = row;
              const isRenaming = renamingTag === node.full;
              return (
                <div
                  key={node.full}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${vItem.start}px)`,
                  }}
                >
                  {isRenaming ? (
                    <div className="flex items-center h-[26px]">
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
                        <div
                          role="treeitem"
                          aria-expanded={collapsible ? !isCollapsed : undefined}
                          tabIndex={0}
                          onClick={() => {
                            if (node.entry) onOpenTag(node.full);
                            else if (collapsible) toggleCollapse(node.full);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              if (node.entry) onOpenTag(node.full);
                              else if (collapsible) toggleCollapse(node.full);
                            }
                            if (e.key === "ArrowRight" && collapsible && isCollapsed) toggleCollapse(node.full);
                            if (e.key === "ArrowLeft" && collapsible && !isCollapsed) toggleCollapse(node.full);
                          }}
                          title={node.entry ? `Show notes tagged #${node.full}` : node.full}
                          style={{ paddingLeft: depth * 16 }}
                          className={cn(
                            "group flex items-center w-full h-[26px] gap-1 rounded-md px-1 text-left text-[13px] font-normal cursor-pointer select-none outline-hidden",
                            "transform-gpu transition-colors duration-75",
                            "text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
                          )}
                        >
                          {collapsible ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={isCollapsed ? `Expand ${node.full}` : `Collapse ${node.full}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleCollapse(node.full);
                              }}
                              className="flex size-4 shrink-0 items-center justify-center rounded p-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
                            >
                              <IconChevronRight
                                size={13}
                                className={cn(
                                  "transition-transform duration-100",
                                  !isCollapsed && "rotate-90",
                                )}
                              />
                            </Button>
                          ) : (
                            <span className="flex size-4 shrink-0 items-center justify-center text-[var(--sat-text-muted)]">
                              <IconTag size={12} stroke={1.75} />
                            </span>
                          )}
                          {/* Parent folders show the plain segment; exact tags
                              show #path at root or the leaf segment when nested
                              (Obsidian `.tag-pane-tag-parent` rule). */}
                          <span className="truncate">
                            {node.entry
                              ? depth > 0
                                ? node.leaf
                                : `#${node.full}`
                              : node.leaf}
                          </span>
                          <span className="ml-auto shrink-0 pl-2 text-[11px] tabular-nums text-[var(--sat-text-muted)]">
                            {node.count}
                          </span>
                        </div>
                      </ContextMenuTrigger>
                      <ContextMenuContent className="w-36 text-xs bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)]">
                        {node.entry && (
                          <ContextMenuItem
                            onClick={() => handleStartRename(node.full)}
                            className="flex items-center gap-2 text-xs text-[var(--sat-text-primary)]"
                          >
                            <IconPencil size={13} />
                            <span>Rename Tag</span>
                          </ContextMenuItem>
                        )}
                        {node.entry && (
                          <ContextMenuItem
                            onClick={() => setDeletingTag(node.full)}
                            className="flex items-center gap-2 text-xs text-[var(--sat-state-danger)] focus:text-[var(--sat-state-danger)]"
                          >
                            <IconTrash size={13} />
                            <span>Delete Tag</span>
                          </ContextMenuItem>
                        )}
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
