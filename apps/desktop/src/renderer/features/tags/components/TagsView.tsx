import { expectSuccess } from "@workspace/platform";
import { type ViewServices, getViewEndpoints } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import { useEffect, useMemo, useState, type FC } from "react";
import {
  buildTagTree,
  collectExpandableTags,
  flattenTree,
  makeHasNestedTag,
  sortTagEntries,
  type TagTreeSortOrder,
} from "../lib/tagTree";
import { getTagRecordsController } from "../lib/tagRecords";
import { useTagRecords } from "../lib/useTagRecords";
import { useTagCounts } from "../lib/useTagCounts";
import { useTagMutations } from "../lib/useTagMutations";
import type { TagCountsAppLike, TagCountsLeafLike } from "../types";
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
export interface TagsViewProps {
  /** App hub slice supplied by the shell wrapper; counts and records pull
   *  through it on the visible-view invalidation cycle (ADR-0139). */
  app?: TagCountsAppLike | null;
  leaf?: TagCountsLeafLike | null;
}

export const TagsView: FC<TagsViewProps> = ({ app, leaf }) => {
  const {
    counts: tags,
    loading,
    stale,
    error: loadError,
    revision,
    visible,
    refresh,
  } = useTagCounts(app, leaf, app?.directTransport);
  const load = refresh;

  const recordsController = getTagRecordsController(app);
  const records = useTagRecords(recordsController);
  const setTagColor = (key: string, color: string | null) =>
    recordsController ? recordsController.setColor(key, color) : Promise.resolve();
  const toggleTagPinned = (key: string) =>
    recordsController ? recordsController.togglePinned(key) : Promise.resolve();

  // Presentation records (color/pin) load once per visible mount; the
  // vault-scoped controller dedupes against TagColorStyles' own load.
  useEffect(() => {
    if (!visible || !app || !recordsController) return;
    void recordsController.load(() =>
      app.endpoints.queries.get_tag_records().then(expectSuccess),
    );
  }, [visible, app, recordsController]);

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

  const {
    renamingTag,
    renameValue,
    setRenameValue,
    clashModal,
    setClashModal,
    deletingTag,
    setDeletingTag,
    renamePlan,
    setRenamePlan,
    canUndo,
    handleStartRename,
    handleCommitRename,
    handleApplyRename,
    handleUndoRename,
    handleConfirmMerge,
    handleConfirmDelete,
    handleCancelRename,
  } = useTagMutations({
    tags,
    onChanged: () => void load(),
    onError: setError,
  });

  // Footer derivations ride the same visible pull as the counts: they
  // refetch after each successful counts pull; a hidden leaf stays idle.
  // The untagged number comes from the count-only hygiene field — the full
  // untagged path list transfers only when the Untagged scope is opened.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const hygienePull = (app?.endpoints ?? getViewEndpoints()).queries
      .get_tag_hygiene()
      .then(expectSuccess);
    void hygienePull
      .then((value) => {
        if (cancelled) return;
        setHygiene({
          tags: Number(value.tags),
          singletons: Number(value.singletons),
        });
        if (typeof value.untagged === "number")
          setUntaggedCount(Number(value.untagged));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [visible, revision, app]);

  const openScope = async (tag: string | null, includeDescendants = false) => {
    try {
      const notes =
        tag === null
          ? await (app?.endpoints ?? getViewEndpoints()).queries
              .get_untagged_notes()
              .then(expectSuccess)
          : await (app?.endpoints ?? getViewEndpoints()).queries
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
        onRenameCancel={handleCancelRename}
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
      />
    </div>
  );
};
