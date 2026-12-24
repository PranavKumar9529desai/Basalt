import { useCallback, useMemo, useRef, useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { type ViewProps } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import { useFolderEntrySelection } from "../hooks/useFolderEntrySelection";
import { useFolderView } from "../hooks/useFolderView";
import { useFolderViewActions } from "../hooks/useFolderViewActions";
import type { FolderViewEntry, FolderViewSort } from "../types";
import { FolderCardsBody } from "./FolderCardsBody";
import { FolderEntryDialogs } from "./FolderEntryDialogs";
import { FolderListBody } from "./FolderListBody";
import { FolderToolbar } from "./FolderToolbar";

/** Remount the folder surface on doc change to reset transient UI state. */
export function FolderView(props: ViewProps) {
  return (
    <FolderViewContent
      key={`${props.tab.path}:${props.tab.docEpoch ?? 0}`}
      {...props}
    />
  );
}

function FolderViewContent({ tab, leaf }: ViewProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const services = useViewServices();
  const [notice, setNotice] = useState<string | null>(null);
  const [dragNotice, setDragNotice] = useState<string | null>(null);

  const view = useFolderView(tab.path);
  const { result, items, loading, error, refresh, ensureRange, patch, reset } =
    view;
  const state = result?.state;
  const layout = state?.layout ?? "cards";
  const sort = state?.sort ?? {
    field: "name" as const,
    direction: "asc" as const,
  };
  const foldersFirst = state?.folders_first ?? true;

  const actions = useFolderViewActions(tab.id, tab.path, refresh);

  const indexForPath = useCallback(
    (path: string) => view.window.indexForPath(path),
    [view.window],
  );

  const entrySelection = useFolderEntrySelection({
    entries: items,
    totalCount: view.totalCount,
    getEntryAt: view.getEntryAt,
    ensureRange: view.ensureRange,
    fetchAllPaths: view.fetchFullOrder,
    indexForPath,
    tab,
    deleteEntry: actions.deleteEntry,
    refresh,
    onError: setNotice,
    openEntry: actions.openEntry,
  });

  const handleLayoutChange = useCallback(
    (next: "cards" | "list") => {
      void patch({ layout: next }).catch((err: unknown) =>
        setNotice(String(err)),
      );
    },
    [patch],
  );

  const handleSortChange = useCallback(
    (nextSort: FolderViewSort, manualOrder?: string[]) => {
      // `manualOrder` here is only the resident subset hint: `patch`
      // replaces an incomplete order with the full evaluated listing
      // fetched before the switch, so a partial window cannot scramble
      // the persisted manual order.
      const payload =
        nextSort.field === "manual"
          ? {
              sort: nextSort,
              manual_order: manualOrder ?? items.map((e) => e.path),
            }
          : { sort: nextSort };
      void patch(payload).catch((err: unknown) => setNotice(String(err)));
    },
    [items, patch],
  );

  const handleToggleFoldersFirst = useCallback(() => {
    void patch({ folders_first: !foldersFirst }).catch((err: unknown) =>
      setNotice(String(err)),
    );
  }, [foldersFirst, patch]);

  const handleManualReorder = useCallback(
    (nextPaths: string[]) => {
      if (sort.field !== "manual") {
        setDragNotice(
          "Switched sort to Manual order to preserve your arrangement.",
        );
        void patch({
          sort: { field: "manual", direction: "asc" },
          manual_order: nextPaths,
        }).catch((err: unknown) => setNotice(String(err)));
        return;
      }
      void patch({ manual_order: nextPaths }).catch((err: unknown) =>
        setNotice(String(err)),
      );
    },
    [patch, sort.field],
  );

  const handleReset = useCallback(async () => {
    setDragNotice(null);
    await reset();
  }, [reset]);

  const folderPath = result?.folder_path ?? view.folderPath;
  const totalCount = result?.total_count ?? items.length;

  const bodyProps = useMemo(
    () => ({
      entries: items,
      totalCount,
      getEntryAt: view.getEntryAt,
      folderPath,
      onRefresh: refresh,
      onReorder: handleManualReorder,
      onMoveToFolder: (src: string, dst: string) =>
        void actions
          .moveToFolder(src, dst)
          .catch((err: unknown) => setNotice(String(err))),
      onMoveSelectedToFolder: (srcs: string[], dst: string) =>
        void entrySelection.moveToFolder(srcs, dst),
      selectedPaths: entrySelection.selectedPaths,
      onExtendSelection: entrySelection.extendSelectionTo,
      onOpenEntry: (
        entry: FolderViewEntry,
        event?: React.MouseEvent,
        index?: number,
      ) => entrySelection.openRow(entry, event, index),
      openTarget: actions.openTarget,
      onRename: entrySelection.rename,
      onDelete: (entry: FolderViewEntry) =>
        void entrySelection.deleteRow(entry),
      onDuplicate: (entry: FolderViewEntry) =>
        void actions
          .duplicateEntry(entry.path)
          .catch((err: unknown) => setNotice(String(err))),
      onVisibleRangeChange: ensureRange,
    }),
    [
      actions,
      ensureRange,
      entrySelection,
      folderPath,
      handleManualReorder,
      items,
      refresh,
      totalCount,
      view.getEntryAt,
    ],
  );

  return (
    /* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- handles bubbling folder-entry shortcuts from interactive child cards and rows */
    <section
      ref={sectionRef}
      aria-label="Folder contents"
      className="flex h-full min-h-0 flex-col bg-[var(--sat-surface-1)]"
      onKeyDown={(event) => entrySelection.handleKeyDown(event)}
    >
      <FolderToolbar
        folderPath={folderPath}
        totalCount={totalCount}
        search={view.search}
        onSearch={view.setSearch}
        layout={layout}
        onLayoutChange={handleLayoutChange}
        sort={sort}
        onSortChange={handleSortChange}
        foldersFirst={foldersFirst}
        onToggleFoldersFirst={handleToggleFoldersFirst}
        onReset={handleReset}
        onRefresh={refresh}
        onNavigateFolder={actions.navigateFolder}
        onCreateNote={() => actions.createNoteInFolder()}
        onCreateFolder={actions.createSubfolder}
        onRevealFolder={
          services.revealFolder
            ? (path) => services.revealFolder?.(path)
            : undefined
        }
        leaf={leaf}
        onNotice={setNotice}
        currentOrder={items.map((e) => e.path)}
        selection={
          entrySelection.selectedPaths.length > 0
            ? {
                selectedPaths: entrySelection.selectedPaths,
                rows: items,
                onMove: (srcs, dst) =>
                  void entrySelection.moveToFolder(srcs, dst),
                onDelete: () => void entrySelection.deleteSelected(),
                onClear: entrySelection.clear,
                onSelectAll: entrySelection.selectAll,
              }
            : undefined
        }
      />

      {dragNotice && (
        <output className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1 sat-type-compact text-[var(--sat-text-secondary)]">
          <span>{dragNotice}</span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setDragNotice(null)}
          >
            Dismiss
          </Button>
        </output>
      )}
      {notice && (
        <div className="shrink-0 border-b border-[var(--sat-state-warning)]/30 px-3 py-1 sat-type-compact text-[var(--sat-state-warning)]">
          {notice}
        </div>
      )}
      {error && (
        <div className="shrink-0 border-b border-[var(--sat-state-danger)]/30 px-3 py-2 sat-type-compact text-[var(--sat-state-danger)]">
          {error}
        </div>
      )}

      {loading && !result ? (
        <div className="min-h-0 flex-1" aria-label="Loading folder" />
      ) : layout === "list" ? (
        <FolderListBody {...bodyProps} />
      ) : (
        <FolderCardsBody {...bodyProps} />
      )}

      <FolderEntryDialogs
        dialog={entrySelection.dialog}
        onRenameValueChange={entrySelection.setRenameValue}
        onSubmitRename={() => void entrySelection.submitRename()}
        onConfirmDelete={() => void entrySelection.confirmDelete()}
        onClose={entrySelection.closeDialog}
      />
    </section>
  );
}
