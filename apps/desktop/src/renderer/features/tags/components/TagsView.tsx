import { invoke } from "@workspace/platform";
import { useViewServices, type ViewServices } from "@workspace/views";
import { useEffect, useMemo, useState, type FC } from "react";
import {
  buildTagTree,
  flattenTree,
  type TagNode,
  type TagTreeSortOrder,
} from "../lib/tagTree";
import { useVaultTagsStore } from "../vaultTagsStore";
import { Button } from "@workspace/ui/components/ui/button";
import { TagBrowseView } from "./TagBrowseView";
import { TagDialogs } from "./TagDialogs";
import { TagFilterInput } from "./TagFilterInput";
import { TagToolbar } from "./TagToolbar";
import { TagTreeView } from "./TagTreeView";

/**
 * Right-dock Tags pane. `get_tag_counts` returns canonical keys with direct
 * and subtree note counts; rows render the subtree count and collapse by
 * path segment. The browse scope lists the notes behind a tag (or the notes
 * with none), and the toolbar carries undo for the last rename/delete.
 */
export const TagsView: FC = () => {
  const tags = useVaultTagsStore((s) => s.counts);
  const loading = useVaultTagsStore((s) => s.loading);
  const stale = useVaultTagsStore((s) => s.stale);
  const loadError = useVaultTagsStore((s) => s.error);
  const load = useVaultTagsStore((s) => s.load);
  useEffect(() => {
    void load();
  }, [load]);

  const records = useVaultTagsStore((s) => s.records);
  const setTagColor = useVaultTagsStore((s) => s.setColor);
  const toggleTagPinned = useVaultTagsStore((s) => s.togglePinned);

  const viewServices: ViewServices = useViewServices();

  const [browse, setBrowse] = useState<{
    label: string;
    notes: string[];
  } | null>(null);
  const [untaggedCount, setUntaggedCount] = useState(0);
  const [hygiene, setHygiene] = useState<{
    tags: number;
    singletons: number;
  } | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [sortOrder, setSortOrder] = useState<TagTreeSortOrder>("count-desc");
  const [showNested, setShowNested] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);

  const [renamingTag, setRenamingTag] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [clashModal, setClashModal] = useState<{
    source: string;
    target: string;
  } | null>(null);
  const [deletingTag, setDeletingTag] = useState<string | null>(null);
  const [renamePlan, setRenamePlan] = useState<{
    source: string;
    target: string;
    notes: number;
    subtags: number;
  } | null>(null);
  const [isOperating, setIsOperating] = useState(false);
  const [canUndo, setCanUndo] = useState(false);

  const refreshTags = () => void load();

  useEffect(() => {
    let cancelled = false;
    void invoke<string[]>("get_untagged_notes")
      .then((notes) => {
        if (!cancelled) setUntaggedCount(notes.length);
      })
      .catch(() => undefined);
    void invoke<{ tags: number; singletons: number }>("get_tag_hygiene")
      .then((value) => {
        if (!cancelled) setHygiene(value);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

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
      (entry) =>
        entry.tag.toLowerCase() === clean.toLowerCase() &&
        entry.tag !== renamingTag,
    );
    if (clash) {
      setClashModal({ source: renamingTag, target: clash.tag });
      setRenamingTag(null);
      return;
    }

    setIsOperating(true);
    try {
      const plan = await invoke<{
        oldTag: string;
        newTag: string;
        notes: number;
        subtags: number;
      }>("plan_tag_rename", { oldTag: renamingTag, newTag: clean });
      setRenamePlan({
        source: renamingTag,
        target: plan.newTag,
        notes: plan.notes,
        subtags: plan.subtags,
      });
      setRenamingTag(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setIsOperating(false);
    }
  };

  const handleApplyRename = async () => {
    if (!renamePlan) return;
    setIsOperating(true);
    try {
      await invoke("tag_rename", {
        oldTag: renamePlan.source,
        newTag: renamePlan.target,
      });
      setCanUndo(true);
      refreshTags();
      setRenamePlan(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setIsOperating(false);
    }
  };

  const handleUndoRename = async () => {
    if (!canUndo) return;
    setIsOperating(true);
    try {
      await invoke("undo_tag_rename");
      setCanUndo(false);
      refreshTags();
    } catch (err) {
      const message = String(err);
      if (message.includes("nothing to undo")) {
        // The snapshot was taken by an earlier session or another pane; the
        // toolbar state, not an error banner, is the feedback.
        setCanUndo(false);
      } else {
        setError(message);
      }
    } finally {
      setIsOperating(false);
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
      setCanUndo(true);
      refreshTags();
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
      setCanUndo(true);
      refreshTags();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsOperating(false);
      setDeletingTag(null);
    }
  };

  const openBrowse = async (label: string, load: () => Promise<string[]>) => {
    try {
      setBrowse({ label, notes: await load() });
    } catch (err) {
      setError(String(err));
    }
  };

  const toggleCollapse = (full: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(full)) next.delete(full);
      else next.add(full);
      return next;
    });
  };

  const sortedTags = useMemo(() => {
    if (!tags) return [];
    return [...tags].sort((a, b) => {
      if (sortOrder === "count-desc")
        return b.recursive - a.recursive || a.tag.localeCompare(b.tag);
      if (sortOrder === "count-asc")
        return a.recursive - b.recursive || a.tag.localeCompare(b.tag);
      const order = a.tag.localeCompare(b.tag);
      return sortOrder === "name-asc" ? order : -order;
    });
  }, [tags, sortOrder]);
  const roots = useMemo(
    () =>
      buildTagTree(
        sortedTags,
        sortOrder,
        (key) => records[key]?.pinned === true,
      ),
    [sortedTags, sortOrder, records],
  );

  const q = filter.trim().toLowerCase();
  const visibleRoots = useMemo(() => {
    if (!q) return roots;
    const matches = sortedTags.filter((entry) =>
      entry.tag.toLowerCase().includes(q),
    );
    return buildTagTree(matches, sortOrder);
  }, [roots, sortedTags, sortOrder, q]);
  const rows = useMemo(() => {
    if (showNested) return flattenTree(visibleRoots, collapsed, q);
    const matchingTags = sortedTags.filter(
      (entry) => !q || entry.tag.toLowerCase().includes(q),
    );
    return matchingTags.map((entry) => ({
      node: {
        full: entry.tag,
        leaf: entry.tag,
        count: entry.recursive,
        entry,
        children: [],
      },
      depth: 0,
      collapsible: false,
      collapsed: false,
    }));
  }, [showNested, visibleRoots, collapsed, q, sortedTags]);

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

  if (browse) {
    return (
      <TagBrowseView
        label={browse.label}
        notes={browse.notes}
        onBack={() => setBrowse(null)}
        onOpen={(path) => void viewServices?.openNote(path)}
      />
    );
  }

  return (
    <div
      className="flex flex-col h-full bg-[var(--sat-surface-2)] overflow-hidden"
      aria-busy={loading || stale}
    >
      <TagToolbar
        sortOrder={sortOrder}
        onSortChange={setSortOrder}
        showNested={showNested}
        onToggleNested={() => setShowNested((value) => !value)}
        expandLabel={expandLabel}
        onToggleExpand={() => {
          if (expandLabel === "Collapse all")
            setCollapsed(new Set(expandableTags));
          else setCollapsed(new Set());
        }}
        searchOpen={searchOpen}
        onToggleSearch={() => {
          setSearchOpen((open) => !open);
          setFilter("");
        }}
        onUndo={() => void handleUndoRename()}
        canUndo={canUndo}
      />
      {searchOpen && tags && tags.length > 0 && (
        <TagFilterInput
          value={filter}
          onChange={setFilter}
          onClear={() => setFilter("")}
        />
      )}

      <TagTreeView
        rows={rows}
        hasTags={Boolean(tags && tags.length > 0)}
        shownError={error ?? loadError}
        filter={filter}
        sortOrder={sortOrder}
        records={records}
        renamingTag={renamingTag}
        renameValue={renameValue}
        onRenameValueChange={setRenameValue}
        onRenameCommit={() => void handleCommitRename()}
        onRenameCancel={() => setRenamingTag(null)}
        onToggleCollapse={toggleCollapse}
        onStartRename={handleStartRename}
        onDelete={setDeletingTag}
        onColor={(full, color) => void setTagColor(full, color)}
        onTogglePinned={(full) => void toggleTagPinned(full)}
        onBrowse={(full) =>
          void openBrowse(`#${full}`, () =>
            invoke<string[]>("get_tag_notes", { tag: full }),
          )
        }
        onSearch={(full) => viewServices?.openSearch?.(`tag:${full}`)}
      />

      {untaggedCount > 0 && (
        <div className="px-3 pb-1 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              void openBrowse("Untagged", () =>
                invoke<string[]>("get_untagged_notes"),
              )
            }
            className="w-full justify-start sat-type-compact text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
          >
            Untagged ({untaggedCount})
          </Button>
        </div>
      )}
      {hygiene && hygiene.tags > 0 && (
        <p className="px-3 pb-2 sat-type-micro text-[var(--sat-text-muted)]">
          {hygiene.tags} tags · {hygiene.singletons} used once
        </p>
      )}

      <TagDialogs
        clash={clashModal}
        onClashOpenChange={(open) => !open && setClashModal(null)}
        onMerge={handleConfirmMerge}
        renamePlan={renamePlan}
        onRenameOpenChange={(open) => !open && setRenamePlan(null)}
        onRenameConfirm={handleApplyRename}
        deletingTag={deletingTag}
        onDeleteOpenChange={(open) => !open && setDeletingTag(null)}
        onDeleteConfirm={handleConfirmDelete}
        isLoading={isOperating}
      />
    </div>
  );
};
