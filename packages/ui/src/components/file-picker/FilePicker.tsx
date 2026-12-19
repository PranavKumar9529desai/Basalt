import { Icon } from "@workspace/ui/components/icons";
import {
  PaletteShell,
  PaletteShellFooter,
  PaletteShellHeader,
  PaletteVirtualList,
  type PaletteExtraRow,
} from "@workspace/ui/components/palette-shell";
import { Button } from "@workspace/ui/components/ui/button";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@workspace/ui/components/ui/segmented-control";
import { useListKeyboardNav } from "@workspace/utils";
import {
  useEffect,
  useMemo,
  useRef,
  type SyntheticEvent,
} from "react";

import { PickerRow } from "./PickerRow";
import type {
  FilePickerProps,
  PickerCandidate,
  PickerControllerState,
} from "./types";
import { useFilePickerController } from "./useFilePickerController";

const CREATE_ROW = Symbol("file-picker-create-row");
const NOOP = () => {};

type NavRow = PickerCandidate | typeof CREATE_ROW;

/**
 * The one file picker for every surface that narrows vault candidates to one.
 * Callers supply candidates and confirmation semantics; chrome, keyboard,
 * focus, selection and accessibility stay behind the shared prompt-shell seam.
 */
export function FilePicker({
  open,
  source,
  onConfirm,
  onClose,
  controller,
  maxWidth = "sm:max-w-[720px]",
}: FilePickerProps) {
  const internal = useFilePickerController(source, open);
  const state: PickerControllerState = controller ?? internal;
  const listId = `${source.idPrefix}-results`;
  const createId = `${source.idPrefix}-create`;

  // Callers supply the exact row list (the switcher merges its recents
  // upstream); the picker renders it untouched.
  const displayResults = state.results;

  // The caller owns canonical create detection (`source.canCreate`): a
  // same-stem non-Markdown row (e.g. `Projects.base`) does not suppress
  // creation of the Markdown note the caller offers.
  const canCreate = Boolean(source.canCreate && state.query.trim());

  const confirm = (candidate: PickerCandidate, event: SyntheticEvent) => {
    onConfirm(candidate, event);
    onClose();
  };

  const confirmCreate = async (event?: { preventDefault: () => void }) => {
    event?.preventDefault();
    if (await state.create()) onClose();
  };

  const navRows = useMemo<NavRow[]>(
    () => (canCreate ? [...displayResults, CREATE_ROW] : displayResults),
    [canCreate, displayResults],
  );

  const selectedRef = useRef(0);
  const nav = useListKeyboardNav<NavRow>({
    items: navRows,
    wrap: true,
    pageSize: source.pageSize ?? 7,
    onEscape: onClose,
    onTab: (event) => {
      const candidate = displayResults[selectedRef.current] ?? null;
      source.onTab?.({ query: state.query, candidate, event });
    },
    onSelect: (row, _index, event) => {
      if (row === CREATE_ROW) {
        void confirmCreate(event);
        return;
      }
      confirm(row, event as unknown as SyntheticEvent);
    },
  });
  selectedRef.current = nav.selectedIndex;

  const { reset } = nav;
  // Fresh results, query edits, or availability changes restart selection at
  // the first row.
  useEffect(() => {
    reset();
  }, [state.query, state.results, canCreate, reset]);

  const totalRows = navRows.length;
  const activeDescendant =
    nav.selectedIndex < displayResults.length
      ? `${listId}-item-${nav.selectedIndex}`
      : canCreate && nav.selectedIndex === displayResults.length
        ? createId
        : undefined;

  const extraRows: PaletteExtraRow[] = canCreate
    ? [
        {
          id: createId,
          render: (isSelected, onSelect) => (
            <Button
              id={createId}
              // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- a virtualized option has no native equivalent
              role="option"
              aria-selected={isSelected}
              variant="ghost"
              tabIndex={-1}
              disabled={state.isCreating}
              className="mx-2 my-0.5 h-[42px] w-[calc(100%-1rem)] justify-start gap-2 rounded-lg border-0 px-3"
              onClick={(event) => {
                event.preventDefault();
                onSelect(event);
              }}
            >
              {/* Same leading-icon slot as PickerRow so the title aligns column-wise. */}
              <Icon
                name="file-plus"
                size={16}
                className="size-4 shrink-0 text-[var(--sat-text-muted)]"
              />
              <span className="min-w-0 flex-1 text-left sat-type-body font-medium">
                Create new note: {state.query.trim()}
              </span>
              {isSelected && (
                <span className="ml-auto shrink-0 sat-type-micro text-[var(--sat-text-muted)]">
                  <span className="flex items-center rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1 py-0.5 font-mono leading-none">
                    ↵
                  </span>
                </span>
              )}
            </Button>
          ),
        },
      ]
    : [];

  return (
    <PaletteShell
      open={open}
      onOpenChange={(next) => !next && onClose()}
      maxWidth={maxWidth}
    >
      <PaletteShellHeader
        value={state.query}
        onChange={(event) => state.setQuery(event.target.value)}
        onKeyDown={nav.onKeyDown}
        placeholder={source.placeholder}
        isLoading={state.isLoading}
        listboxId={listId}
        expanded={totalRows > 0}
        activeDescendant={activeDescendant}
        onClear={() => state.setQuery("")}
        onClose={onClose}
        leadingIcon={source.leadingIcon}
      />

      {source.kinds && source.kinds.length > 0 && (
        <div className="flex shrink-0 items-center border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/40 px-4 py-1.5 select-none">
          <SegmentedControl
            name="file-picker-kind"
            aria-label="File kind"
            size="sm"
            value={source.kind ?? null}
            onValueChange={(next) => source.onKindChange?.(next)}
            className="rounded-[var(--sat-radius-sm)]"
          >
            {source.kinds.map((kind) => (
              <SegmentedControlItem key={kind} value={kind} className="capitalize">
                {kind}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
      )}

      {state.error && (
        <p className="shrink-0 px-4 py-3 sat-type-body text-[var(--sat-state-danger)]">
          {state.error}
        </p>
      )}

      <PaletteVirtualList
        items={displayResults}
        extraRows={extraRows}
        onSelectExtra={(_index, event) => {
          event?.preventDefault();
          void confirmCreate(event);
        }}
        selectedIndex={nav.selectedIndex}
        scrollRequest={nav.scrollRequest}
        onHoverIndex={nav.hover}
        getItemKey={(candidate) => candidate.id}
        id={listId}
        ariaLabel="Files"
        emptyText={state.query ? source.emptyLabel : "No files found"}
        maxHeight={360}
        estimateSize={46}
        // The empty query shows a caller-merged list; the first character
        // swaps to ranked results and lands as a plain layout change.
        reflowEnabled={state.query.trim().length > 0}
        onSelect={NOOP}
        renderItem={(candidate, isSelected, optionId) => (
          <PickerRow
            candidate={candidate}
            isSelected={isSelected}
            optionId={optionId}
            query={state.query}
            onSelect={(event) => confirm(candidate, event)}
          />
        )}
      />

      {state.createError && (
        <p className="shrink-0 px-4 py-3 sat-type-body text-[var(--sat-state-danger)]">
          {state.createError}
        </p>
      )}

      <PaletteShellFooter hints={source.footerHints} />
    </PaletteShell>
  );
}
