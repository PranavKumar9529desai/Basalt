import { Icon } from "@workspace/ui/components/icons";
import {
  PaletteShell,
  PaletteShellFooter,
  PaletteShellHeader,
  PaletteVirtualList,
} from "@workspace/ui/components/palette-shell";
import { Button } from "@workspace/ui/components/ui/button";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@workspace/ui/components/ui/segmented-control";
import { label } from "@workspace/utils";
import {
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type SyntheticEvent,
} from "react";

import { PickerRow } from "./PickerRow";
import type {
  FilePickerProps,
  PickerCandidate,
  PickerControllerState,
} from "./types";
import { useFilePickerController } from "./useFilePickerController";

/**
 * The one file picker for every surface that narrows vault candidates to one.
 * Callers supply candidates and confirmation semantics; chrome, keyboard,
 * focus and accessibility stay behind this interface.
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
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = `${source.idPrefix}-results`;
  const createId = `${source.idPrefix}-create`;

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [open]);

  // Recents are prioritised only while the query is empty; ranked results stay
  // untouched as soon as the caller starts typing.
  const displayResults = useMemo(() => {
    const recents = source.recents;
    if (state.query.trim() || !recents || recents.length === 0)
      return state.results;
    const byId = new Map(
      state.results.map((candidate) => [candidate.id, candidate]),
    );
    const recentIds = new Set(recents);
    return [
      ...recents.map(
        (path): PickerCandidate =>
          byId.get(path) ?? { id: path, title: label(path), subtitle: "" },
      ),
      ...state.results.filter((candidate) => !recentIds.has(candidate.id)),
    ];
  }, [state.query, state.results, source.recents]);

  // The caller owns canonical create detection (`source.canCreate`): a
  // same-stem non-Markdown row (e.g. `Projects.base`) does not suppress
  // creation of the Markdown note the caller offers.
  const canCreate = Boolean(source.canCreate && state.query.trim());

  const total = displayResults.length + (canCreate ? 1 : 0);
  const selectedIndex = Math.min(state.selectedIndex, Math.max(total - 1, 0));
  const selectNext = useMemo(
    () => () => {
      if (total === 0) return;
      state.selectNext();
    },
    [state, total],
  );

  const confirm = (candidate: PickerCandidate, event: SyntheticEvent) => {
    onConfirm(candidate, event);
    onClose();
  };

  const confirmCreate = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (await state.create()) onClose();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      selectNext();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      state.selectPrev();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "Enter") {
      if (canCreate && selectedIndex === displayResults.length) {
        void confirmCreate(event);
        return;
      }
      const candidate = displayResults[selectedIndex];
      if (candidate) {
        event.preventDefault();
        confirm(candidate, event);
      }
    }
  };

  const activeDescendant =
    canCreate && selectedIndex === displayResults.length
      ? createId
      : displayResults[selectedIndex]
        ? `${listId}-item-${selectedIndex}`
        : undefined;

  return (
    <PaletteShell
      open={open}
      onOpenChange={(next) => !next && onClose()}
      maxWidth={maxWidth}
    >
      <PaletteShellHeader
        inputRef={inputRef}
        value={state.query}
        onChange={(event) => state.setQuery(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={source.placeholder}
        isLoading={state.isLoading}
        onClear={() => {
          state.setQuery("");
          inputRef.current?.focus();
        }}
        onClose={onClose}
        leadingIcon={source.leadingIcon}
        inputProps={{
          role: "combobox",
          "aria-expanded": displayResults.length > 0 || canCreate,
          "aria-controls": listId,
          "aria-activedescendant": activeDescendant,
          "aria-autocomplete": "list",
        }}
      />

      {source.kinds && source.kinds.length > 0 && (
        <div className="flex items-center border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/40 px-4 py-1.5 select-none">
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
        <p className="px-4 py-3 sat-type-body text-[var(--sat-state-danger)]">
          {state.error}
        </p>
      )}

      <PaletteVirtualList
        items={displayResults}
        selectedIndex={selectedIndex}
        getItemKey={(candidate) => candidate.id}
        id={listId}
        ariaLabel="Files"
        emptyText={state.query ? source.emptyLabel : "No files found"}
        maxHeight={360}
        estimateSize={46}
        // The empty query shows recents from a different source; the first
        // character swaps that source and lands as a plain layout change.
        reflowEnabled={state.query.trim().length > 0}
        onSelect={() => {}}
        renderItem={(candidate, isSelected, optionId) => (
          <PickerRow
            candidate={candidate}
            isSelected={isSelected}
            optionId={optionId}
            query={state.query}
            onSelect={(event: MouseEvent<HTMLButtonElement>) =>
              confirm(candidate, event)
            }
          />
        )}
      />

      {canCreate && (
        <Button
          id={createId}
          // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- a virtualized option has no native equivalent
          role="option"
          aria-selected={selectedIndex === displayResults.length}
          variant="ghost"
          tabIndex={-1}
          disabled={state.isCreating}
          className="mx-2 my-0.5 h-[42px] w-[calc(100%-1rem)] justify-start gap-2 rounded-lg border-0 px-3"
          onClick={(event) => void confirmCreate(event)}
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
          {selectedIndex === displayResults.length && (
            <span className="ml-auto shrink-0 sat-type-micro text-[var(--sat-text-muted)]">
              <span className="flex items-center rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1 py-0.5 font-mono leading-none">
                ↵
              </span>
            </span>
          )}
        </Button>
      )}
      {state.createError && (
        <p className="px-4 py-3 sat-type-body text-[var(--sat-state-danger)]">
          {state.createError}
        </p>
      )}

      <PaletteShellFooter hints={source.footerHints} />
    </PaletteShell>
  );
}
