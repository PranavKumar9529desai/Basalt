import { expectSuccess, queries } from "@workspace/platform";
import { useViewServices, type ViewServices } from "@workspace/views";
import { useEffect, useMemo, useState, type FC } from "react";
import {
  buildTagTree,
  collectExpandableTags,
  flattenTree,
  makeHasNestedTag,
  sortTagEntries,
  type TagTreeSortOrder,
} from "../lib/tagTree";
import { useVaultTagsStore } from "../vaultTagsStore";
import { SearchInput } from "@workspace/ui/components/ui/search-input";
import { TagBrowseView } from "./TagBrowseView";
import { TagDialogs } from "./TagDialogs";
import { TagHygieneFooter } from "./TagHygieneFooter";
import { TagToolbar } from "./TagToolbar";
import { TagTreeView, type TagItemRow, type TagRow } from "./TagTreeView";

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
  const [searchOpen, setSearchOpen] = useState(false);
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
    void queries
      .get_untagged_notes()
      .then(expectSuccess)
      .then((notes) => {
        if (!cancelled) setUntaggedCount(notes.length);
      })
      .catch(() => undefined);
    void queries
      .get_tag_hygiene()
      .then(expectSuccess)
      .then((value) => {
        if (!cancelled)
          setHygiene({
            tags: Number(value.tags),
            singletons: Number(value.singletons),
          });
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
      const plan = await queries
        .plan_tag_rename({
          old_tag: renamingTag,
          new_tag: clean,
        })
        .then(expectSuccess);
      setRenamePlan({
        source: plan.old_tag,
        target: plan.new_tag,
        notes: Number(plan.notes),
        subtags: Number(plan.subtags),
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
      await queries
        .tag_rename({
          old_tag: renamePlan.source,
          new_tag: renamePlan.target,
        })
        .then(expectSuccess);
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
      await queries.undo_tag_rename().then(expectSuccess);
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
      await queries
        .tag_rename({
          old_tag: clashModal.source,
          new_tag: clashModal.target,
        })
        .then(expectSuccess);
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
      await queries.tag_delete({ tag: deletingTag }).then(expectSuccess);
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
          ? await queries.get_untagged_notes().then(expectSuccess)
          : await queries
              .get_tag_notes({ tag, include_descendants: includeDescendants })
              .then(expectSuccess);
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
    return singletonOnly
      ? matches.filter((entry) => entry.count === 1)
      : matches;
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

  const hasNestedTag = useMemo(
    () => makeHasNestedTag(new Set(sortedTags.map((entry) => entry.tag))),
    [sortedTags],
  );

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

  const expandableTags = collectExpandableTags(roots);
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
      <div className="flex h-8 shrink-0 items-center justify-center px-2">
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
          onUndo={() => void handleUndoRename()}
          canUndo={canUndo}
          searchOpen={searchOpen}
          hasFilter={filter.length > 0}
          onToggleSearch={() => {
            setSearchOpen((open) => {
              if (open) setFilter("");
              return !open;
            });
          }}
        />
      </div>

      {searchOpen && Boolean(tags && tags.length > 0) && (
        <div className="shrink-0 px-2 pt-2">
          <SearchInput
            aria-label="Filter tags"
            placeholder="Filter tags…"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onClear={() => setFilter("")}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setSearchOpen(false);
                setFilter("");
              }
            }}
            // eslint-disable-next-line jsx-a11y/no-autofocus -- the filter mounts focused; Escape closes it
            autoFocus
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
        onBrowse={(full, includeDescendants) =>
          void openScope(full, includeDescendants)
        }
        onSearch={(full) => viewServices?.openSearch?.(`tag:${full}`)}
        onClearFilter={() => {
          setFilter("");
          setSingletonOnly(false);
        }}
      />

      <TagHygieneFooter
        untaggedCount={untaggedCount}
        singletonsCount={hygiene?.singletons ?? 0}
        totalTagsCount={hygiene?.tags ?? tags?.length ?? 0}
        singletonOnly={singletonOnly}
        onOpenUntagged={() => void openScope(null)}
        onToggleSingletonOnly={() => setSingletonOnly((value) => !value)}
      />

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
