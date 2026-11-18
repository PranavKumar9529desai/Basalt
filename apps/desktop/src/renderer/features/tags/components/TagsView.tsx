import { invoke } from "@workspace/platform";
import { useViewServices, type ViewServices } from "@workspace/views";
import { useEffect, useMemo, useState, type FC } from "react";
import {
  buildTagTree,
  flattenTree,
  sortTagEntries,
  type TagNode,
  type TagTreeSortOrder,
} from "../lib/tagTree";
import { useVaultTagsStore } from "../vaultTagsStore";
import { Button } from "@workspace/ui/components/ui/button";
import { TagBrowseView } from "./TagBrowseView";
import { TagDialogs } from "./TagDialogs";
import { TagFilterInput } from "./TagFilterInput";
import { TagToolbar } from "./TagToolbar";
import {
  TagTreeView,
  type TagItemRow,
  type TagRow,
} from "./TagTreeView";

/** Tag scope currently open in the pane. `tag: null` is the untagged scope. */
interface BrowseState {
  tag: string | null;
  notes: string[];
}

/**
 * Right-dock Tags pane. `get_tag_counts` returns canonical keys with direct
 * and subtree note counts; the tree shelves pinned tags, folds namespace rows,
 * and opens a tag's notes only from click (leaf), Cmd/Ctrl+Enter, or the row's
 * explicit browse action.
 *
 * A collapsed name is free text; `/` is not bound here because shortcuts
 * belong to the keybinding service, not a pane listener.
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

  let viewServices: ViewServices | null = null;
  try {
    viewServices = useViewServices();
  } catch {
    // Unit tests mount the pane without the shell provider.
  }

  const [browse, setBrowse] = useState<BrowseState | null>(null);
  const [untaggedCount, setUntaggedCount] = useState(0);
  const [hygiene, setHygiene] = useState<{
    tags: number;
    singletons: number;
  } | null>(null);
  const [filter, setFilter] = useState("");
  const [singletonOnly, setSingletonOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [sortOrder, setSortOrder] = useState<TagTreeSortOrder>("count-desc");
  const [showNested, setShowNested] = useState(true);
  const [pinnedCollapsed, setPinnedCollapsed] = useState(false);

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

  const openScope = async (tag: string | null, includeDescendants = false) => {
    try {
      const notes =
        tag === null
          ? await invoke<string[]>("get_untagged_notes")
          : await invoke<string[]>("get_tag_notes", { tag, includeDescendants });
      setBrowse({ tag, notes });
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

  const sortedTags = useMemo(
    () => (tags ? sortTagEntries(tags, sortOrder) : []),
    [tags, sortOrder],
  );

  const q = filter.trim().toLowerCase();
  const scopedTags = useMemo(() => {
    const matches = q
      ? sortedTags.filter((entry) => entry.tag.toLowerCase().includes(q))
      : sortedTags;
    return singletonOnly ? matches.filter((entry) => entry.count === 1) : matches;
  }, [sortedTags, q, singletonOnly]);

  // Shelves only make sense on the unfiltered list; a filter is a query, not a
  // rearrangement of the taxonomy.
  const showShelves = !q && !singletonOnly;
  const pinnedEntries = useMemo(
    () =>
      showShelves
        ? scopedTags.filter((entry) => records[entry.tag]?.pinned === true)
        : [],
    [scopedTags, showShelves, records],
  );
  const treeEntries = useMemo(
    () =>
      showShelves
        ? scopedTags.filter((entry) => records[entry.tag]?.pinned !== true)
        : scopedTags,
    [scopedTags, showShelves, records],
  );
  const roots = useMemo(
    () => buildTagTree(treeEntries, sortOrder),
    [treeEntries, sortOrder],
  );

  const hasNestedTag = useMemo(() => {
    const keys = new Set(sortedTags.map((entry) => entry.tag));
    return (key: string) => {
      const prefix = `${key}/`;
      for (const candidate of keys) {
        if (candidate.startsWith(prefix)) return true;
      }
      return false;
    };
  }, [sortedTags]);

  const rows = useMemo<TagRow[]>(() => {
    const pinnedRows: TagItemRow[] = pinnedEntries.map((entry) => ({
      kind: "tag",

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
      pinned: true,
      includeDescendants: hasNestedTag(entry.tag),
    }));

    const treeRows: TagItemRow[] = showNested
      ? flattenTree(roots, collapsed, q).map((row) => ({
          kind: "tag",
          ...row,
          pinned: false,
          includeDescendants: row.collapsible,
        }))
      : treeEntries.map((entry) => ({
          kind: "tag",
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
          pinned: false,
          includeDescendants: hasNestedTag(entry.tag),
        }));

    const out: TagRow[] = [];
    if (pinnedRows.length > 0) {
      out.push({
        kind: "section",
        id: "pinned",
        label: "Pinned",
        foldable: true,
        collapsed: pinnedCollapsed,
      });
      if (!pinnedCollapsed) out.push(...pinnedRows);
      if (treeRows.length > 0) {
        out.push({ kind: "section", id: "all", label: "All tags" });
      }
    }
    out.push(...treeRows);
    return out;
  }, [
    pinnedEntries,
    treeEntries,
    roots,
    collapsed,
    q,
    showNested,
    hasNestedTag,
    pinnedCollapsed,
  ]);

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
        tag={browse.tag}
        notes={browse.notes}
        onBack={() => setBrowse(null)}
        onOpenScope={(tag) => void openScope(tag, true)}
        onOpen={(path) => void viewServices?.openNote(path)}
      />
    );
  }

  return (
    <div
      className="flex flex-col h-full bg-[var(--sat-surface-2)] overflow-hidden"
      aria-busy={loading || stale}
    >
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[var(--sat-layout-border)] px-2">
        <span className="sat-type-label font-medium uppercase tracking-wider text-[var(--sat-text-muted)]">
          Tags
        </span>
        <TagToolbar
          sortOrder={sortOrder}
          onSortChange={setSortOrder}
          showNested={showNested}
          onToggleNested={() => setShowNested((value) => !value)}
          expandLabel={expandLabel}
          onToggleExpand={() => {
            if (expandLabel === "Collapse all") setCollapsed(new Set(expandableTags));
            else setCollapsed(new Set());
          }}
          onUndo={() => void handleUndoRename()}
          canUndo={canUndo}

        />
      </div>

      {tags && tags.length > 0 && (
        <div className="shrink-0 px-2 pt-2">
          <TagFilterInput
            value={filter}
            onChange={setFilter}
            onClear={() => setFilter("")}
          />
        </div>
      )}

      <TagTreeView
        rows={rows}
        isLoading={loading}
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
        onToggleSection={() => setPinnedCollapsed((value) => !value)}
        onStartRename={handleStartRename}
        onDelete={setDeletingTag}
        onColor={(full, color) => void setTagColor(full, color)}
        onTogglePinned={(full) => void toggleTagPinned(full)}
        onBrowse={(full, includeDescendants) => void openScope(full, includeDescendants)}
        onSearch={(full) => viewServices?.openSearch?.(`tag:${full}`)}
        onClearFilter={() => {
          setFilter("");
          setSingletonOnly(false);
        }}
      />

      <div className="flex shrink-0 items-center gap-2 px-2.5 pb-1 pt-1 mb-[calc(var(--sat-chrome-status-bar-height)+4px)] sat-type-label text-[var(--sat-text-faint)]">
        {untaggedCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void openScope(null)}
            className="h-5 gap-1 rounded-[var(--sat-radius-sm)] px-0.5 sat-type-label font-normal text-[var(--sat-text-faint)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
          >
            Untagged
            <span className="tabular-nums text-[var(--sat-text-muted)]">
              {untaggedCount}
            </span>
          </Button>
        )}
        {untaggedCount > 0 && Boolean(hygiene?.singletons) && (
          <span aria-hidden="true">·</span>
        )}
        {Boolean(hygiene?.singletons) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={singletonOnly}
            onClick={() => setSingletonOnly((value) => !value)}
            className={
              singletonOnly
                ? "h-5 gap-1 rounded-[var(--sat-radius-sm)] px-0.5 sat-type-label font-normal text-[var(--sat-accent-primary)] hover:bg-transparent hover:text-[var(--sat-accent-primary)]"
                : "h-5 gap-1 rounded-[var(--sat-radius-sm)] px-0.5 sat-type-label font-normal text-[var(--sat-text-faint)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
            }
          >
            Used once
            <span className="tabular-nums text-[var(--sat-text-muted)]">
              {hygiene?.singletons}
            </span>
          </Button>
        )}
        <span className="ml-auto tabular-nums text-[var(--sat-text-muted)]">{hygiene?.tags ?? tags?.length ?? 0} tags</span>
      </div>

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
