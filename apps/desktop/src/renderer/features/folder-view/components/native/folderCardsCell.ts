import { cn } from "@workspace/ui/lib/utils";
import { DisposableStore } from "@workspace/utils/pure";
import type { ViewServices } from "@workspace/app-api";
import type { ActiveGridDrag } from "../../lib/gridDrag";
import type { CardGridLayout } from "../../lib/gridLayout";
import type { MarkdownThumbnailRuntime } from "../../lib/markdownThumbnail";
import type { FolderViewEntry } from "../../types";
import { resolveEntryMenuAnchor } from "./folderBodyTypes";
import { createFolderCard } from "./folderCard";
import { createFolderNoteCard } from "./folderNoteCard";

export interface MountedCardCell {
  readonly key: string;
  readonly slot: HTMLDivElement;
  readonly inner: HTMLDivElement;
  readonly store: DisposableStore;
  kind: "folder" | "note" | "placeholder";
  entry?: FolderViewEntry;
  card:
    | ReturnType<typeof createFolderCard>
    | ReturnType<typeof createFolderNoteCard>
    | null;
}

export interface CardCellDeps {
  readonly onOpen: (path: string, event?: MouseEvent) => void;
  readonly onOpenMenu: (entry: FolderViewEntry, anchor: HTMLElement) => void;
  readonly onRefresh: () => Promise<void>;
  readonly onCreateNoteInFolder: (
    folderPath: string,
  ) => void | Promise<void>;
  readonly onPointerDown: (entry: FolderViewEntry, event: PointerEvent) => void;
  readonly thumbnailRuntime: MarkdownThumbnailRuntime;
  readonly services?: ViewServices;
}

export interface CardCellSyncState {
  readonly layout: CardGridLayout;
  readonly selectedPaths: readonly string[];
  readonly dragState: ActiveGridDrag | null;
  readonly arrivingPath: string | null;
  readonly tabIndex: number;
}

export function createCardCell(
  key: string,
  kind: MountedCardCell["kind"],
  entry: FolderViewEntry | undefined,
  row: HTMLDivElement,
  itemIndex: number,
  deps: CardCellDeps,
): MountedCardCell {
  const slot = document.createElement("div");
  slot.setAttribute("role", "gridcell");
  slot.tabIndex = -1;
  slot.dataset.virtualIndex = String(itemIndex);
  slot.style.aspectRatio = "5 / 6";
  const inner = document.createElement("div");
  inner.className = "h-full w-full";
  slot.appendChild(inner);
  const store = new DisposableStore();
  const cell: MountedCardCell = {
    key,
    slot,
    inner,
    store,
    kind,
    entry,
    card: null,
  };
  if (kind === "placeholder") {
    slot.dataset.loadingItem = "true";
    slot.setAttribute("aria-label", "Loading item");
    slot.setAttribute("aria-busy", "true");
    slot.className =
      "relative h-full w-full rounded-[var(--sat-radius-lg)] bg-[var(--sat-surface-2)]/30";
  } else {
    store.addEventListener(slot, "pointerdown", (event) => {
      const current = cell.entry;
      if (current) deps.onPointerDown(current, event as PointerEvent);
    });
    store.addEventListener(slot, "contextmenu", (event) => {
      const current = cell.entry;
      if (!current) return;
      event.preventDefault();
      event.stopPropagation();
      deps.onOpenMenu(current, resolveEntryMenuAnchor(slot));
    });
  }
  row.appendChild(slot);
  return cell;
}

export function syncCardCell(
  cell: MountedCardCell,
  entry: FolderViewEntry,
  itemIndex: number,
  state: CardCellSyncState,
  deps: CardCellDeps,
): void {
  const isFolder = entry.is_folder;
  const kind = isFolder ? "folder" : "note";
  if (cell.kind !== kind || !cell.card) {
    cell.card?.destroy();
    cell.inner.replaceChildren();
    cell.card = isFolder
      ? createFolderCard(
          {
            entry,
            cardWidth: state.layout.cardWidth,
            isDropTarget: false,
            isArriving: false,
            tabIndex: state.tabIndex,
          },
          deps,
        )
      : createFolderNoteCard(
          {
            entry,
            cardWidth: state.layout.cardWidth,
            tabIndex: state.tabIndex,
          },
          deps,
        );
    cell.kind = kind;
    cell.inner.appendChild(cell.card.element);
  }
  cell.entry = entry;
  const selected = state.selectedPaths.includes(entry.path);
  const isDragged = state.dragState?.sourcePath === entry.path;
  const isDropTarget =
    state.dragState !== null &&
    Boolean(entry.is_folder) &&
    state.dragState.dropTargetPath === entry.path;
  const isArriving = state.arrivingPath === entry.path;
  cell.slot.dataset.gridCardKey = entry.path;
  cell.slot.dataset.virtualIndex = String(itemIndex);
  if (isDragged) cell.slot.dataset.draggingCard = "true";
  else delete cell.slot.dataset.draggingCard;
  if (selected) cell.slot.dataset.selected = "true";
  else delete cell.slot.dataset.selected;
  cell.slot.setAttribute("aria-selected", selected ? "true" : "false");
  cell.slot.className = cn(
    "relative h-full w-full",
    isDragged &&
      "rounded-[var(--sat-radius-lg)] bg-[var(--sat-surface-2)]/45",
    selected &&
      "rounded-[var(--sat-radius-xl)] ring-1 ring-[color-mix(in_oklch,var(--sat-accent-primary)_55%,transparent)]",
  );
  cell.inner.className = isDragged
    ? "h-full w-full pointer-events-none opacity-0"
    : "h-full w-full";
  if (isFolder) {
    (cell.card as ReturnType<typeof createFolderCard>).update({
      entry,
      cardWidth: state.layout.cardWidth,
      isDropTarget,
      isArriving,
      tabIndex: state.tabIndex,
    });
  } else {
    (cell.card as ReturnType<typeof createFolderNoteCard>).update({
      entry,
      cardWidth: state.layout.cardWidth,
      tabIndex: state.tabIndex,
    });
  }
}

export function destroyCardCell(cell: MountedCardCell): void {
  cell.store.dispose();
  cell.card?.destroy();
  cell.slot.remove();
}
