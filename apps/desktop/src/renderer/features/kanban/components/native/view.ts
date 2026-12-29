/**
 * Native kanban leaf surface: conflict banner, board, archive and floating
 * settings wired to one KanbanDocumentController, BoardPrefs and the pointer
 * DnD controller. Shared by the native BasaltView factory and the temporary
 * React wrapper.
 */
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore, effect } from "@workspace/utils/pure";
import type { KanbanBoard } from "../../types";
import { createBoardPrefs, type BoardPrefs } from "../../lib/boardPrefs";
import {
  addCard,
  addLane,
  archiveCard,
  createCard,
  deleteArchivedCard,
  removeCard,
  removeLane,
  renameLane,
  restoreArchivedCard,
  toggleCard,
  updateCardTitle,
} from "../../lib/board";
import type { KanbanDocumentController } from "../../hooks/kanbanDocumentLease";
import { createKanbanDnd } from "../../hooks/kanbanDnd";
import { mountNativeArchive, type NativeArchiveHandle } from "./archive";
import { mountNativeBoard, type NativeBoardHandle, type NativeBoardOptions } from "./board";
import { mountKanbanSettings, type KanbanSettingsHandle } from "./settings";

const LOADING_CLASS =
  "flex h-full items-center justify-center bg-[var(--sat-surface-1)] sat-type-body text-[var(--sat-text-secondary)]";
const CONFLICT_BANNER_CLASS =
  "flex shrink-0 items-center gap-3 border-b border-[var(--sat-state-danger)] bg-[var(--sat-state-danger)]/10 px-3 py-2 sat-type-body text-[var(--sat-text-primary)]";
const CONFLICT_KEEP_CLASS =
  "inline-flex h-6 items-center justify-center rounded-md border border-transparent bg-[var(--sat-state-danger)] px-2 sat-type-compact font-medium text-[var(--sat-text-inverse)] hover:opacity-90";
const CONFLICT_RELOAD_CLASS =
  "inline-flex h-6 items-center justify-center rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]";

export interface KanbanLeafViewState {
  readonly type: "kanban";
  readonly boardScrollLeft: number;
}

export interface MountKanbanViewOptions {
  readonly controller: KanbanDocumentController;
  readonly prefs?: BoardPrefs;
  readonly initialViewState?: unknown;
}

export interface KanbanViewMountHandle {
  readonly element: HTMLDivElement;
  getViewState(): KanbanLeafViewState;
  updateViewState(state: unknown): void;
  onShow(): void;
  onHide(): void;
  destroy(): void;
}

function readScrollLeft(state: unknown): number | null {
  if (!state || typeof state !== "object") return null;
  const record = state as { type?: unknown; boardScrollLeft?: unknown };
  if (record.type !== "kanban" || typeof record.boardScrollLeft !== "number") {
    return null;
  }
  return record.boardScrollLeft;
}

export function mountKanbanView(
  containerEl: HTMLElement,
  options: MountKanbanViewOptions,
): KanbanViewMountHandle {
  const controller = options.controller;
  const prefs = options.prefs ?? createBoardPrefs();
  const disposables = new DisposableStore();
  let destroyed = false;
  let freshLaneIndex: number | null = null;
  let pendingScrollLeft: number | null = readScrollLeft(options.initialViewState);
  let hasDndBoard = false;
  let lastDndBoard: KanbanBoard | null = null;
  let boardHandle: NativeBoardHandle | null = null;
  let surfaceKey = "";

  const root = document.createElement("div");
  root.className =
    "relative flex h-full min-h-0 flex-col bg-[var(--sat-surface-1)]";
  root.setAttribute("data-basalt-kanban-leaf", "");

  const loadingEl = document.createElement("div");
  loadingEl.className = LOADING_CLASS;
  loadingEl.textContent = "Loading board…";

  const notBoardEl = document.createElement("div");
  notBoardEl.className = LOADING_CLASS;
  notBoardEl.textContent = "This note is not a kanban board.";

  const banner = document.createElement("div");
  banner.className = CONFLICT_BANNER_CLASS;
  banner.setAttribute("role", "alert");
  const bannerText = document.createElement("span");
  bannerText.className = "flex-1 sat-type-compact leading-snug";
  bannerText.textContent =
    "File changed externally. Keep your edits or reload from disk?";
  const keepBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className: CONFLICT_KEEP_CLASS,
    onClick: () => {
      void controller.resolveConflictKeepMine().catch(() => undefined);
    },
  });
  keepBtn.element.textContent = "Keep mine";
  const reloadBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className: CONFLICT_RELOAD_CLASS,
    onClick: () => {
      void controller.resolveConflictReload().catch(() => undefined);
    },
  });
  reloadBtn.element.textContent = "Reload from disk";
  banner.append(bannerText, keepBtn.element, reloadBtn.element);

  const boardRow = document.createElement("div");
  boardRow.className = "flex min-h-0 flex-1";
  const boardWrap = document.createElement("div");
  boardWrap.className = "min-h-0 min-w-0 flex-1";
  boardRow.appendChild(boardWrap);

  const archiveHandle: NativeArchiveHandle = mountNativeArchive({
    onRestore: (entryIndex) => {
      controller.mutate((board) => restoreArchivedCard(board, entryIndex, 0));
    },
    onDelete: (entryIndex) => {
      controller.mutate((board) => deleteArchivedCard(board, entryIndex));
    },
  });

  const settingsHandle: KanbanSettingsHandle = mountKanbanSettings(prefs, {
    floating: false,
  });
  const settingsWrap = document.createElement("div");
  settingsWrap.className =
    "flex shrink-0 flex-col items-center bg-[var(--sat-surface-2)] px-1.5 pt-2.5";
  settingsWrap.appendChild(settingsHandle.element);
  boardRow.appendChild(settingsWrap);

  const dnd = createKanbanDnd({
    board: null,
    applyMutation: (mutate) => controller.mutate(mutate),
  });

  const setSurface = (key: string, children: HTMLElement[]): void => {
    if (surfaceKey === key) return;
    surfaceKey = key;
    root.replaceChildren(...children);
  };

  const refreshDnd = (): void => {
    if (destroyed) return;
    const board = controller.board.get();
    if (hasDndBoard && board === lastDndBoard) return;
    hasDndBoard = true;
    lastDndBoard = board;
    dnd.updateBoard(board);
  };

  const boardOptionsFor = (board: KanbanBoard): NativeBoardOptions => ({
    board,
    items: dnd.items.get(),
    activeDrag: dnd.activeDrag.get(),
    activeId: dnd.activeId.get(),
    overLaneId: dnd.overLaneId.get(),
    overCardId: dnd.overCardId.get(),
    laneWidth: prefs.laneWidth.get(),
    newCardPosition: prefs.newCardPosition.get(),
    hideDates: prefs.hideDates.get(),
    hideTags: prefs.hideTags.get(),
    freshLaneIndex,
    dnd,
    onFreshConsumed: () => {
      freshLaneIndex = null;
    },
    onToggle: (laneIndex, entryIndex) => {
      controller.mutate((next) => toggleCard(next, laneIndex, entryIndex));
    },
    onRename: (laneIndex, entryIndex, title) => {
      controller.mutate((next) =>
        updateCardTitle(next, laneIndex, entryIndex, title),
      );
    },
    onRenameLane: (laneIndex, title) => {
      controller.mutate((next) => renameLane(next, laneIndex, title));
    },
    onAddCard: (laneIndex, title) => {
      const position = prefs.newCardPosition.get();
      controller.mutate((next) =>
        addCard(next, laneIndex, createCard(title), position),
      );
    },
    onAddLane: (title) => {
      const current = controller.board.get();
      if (current) freshLaneIndex = current.lanes.length;
      controller.mutate((next) => addLane(next, title));
    },
    onRemoveLane: (laneIndex) => {
      controller.mutate((next) => removeLane(next, laneIndex));
    },
    onArchiveCard: (laneIndex, entryIndex) => {
      controller.mutate((next) => archiveCard(next, laneIndex, entryIndex));
    },
    onDeleteCard: (laneIndex, entryIndex) => {
      controller.mutate((next) => removeCard(next, laneIndex, entryIndex));
    },
  });

  const sync = (): void => {
    if (destroyed) return;
    const board = controller.board.get();
    const isLoaded = controller.isLoaded.get();
    const conflict = controller.hasConflict.get();

    if (!isLoaded) {
      setSurface("loading", [loadingEl]);
      return;
    }
    if (!board) {
      setSurface("not-board", [notBoardEl]);
      return;
    }

    const boardOptions = boardOptionsFor(board);
    if (!boardHandle) {
      boardHandle = mountNativeBoard(boardOptions);
      boardWrap.replaceChildren(boardHandle.element);
      if (pendingScrollLeft !== null) {
        boardHandle.setScrollLeft(pendingScrollLeft);
        pendingScrollLeft = null;
      }
    } else {
      boardHandle.update(boardOptions);
    }

    archiveHandle.update(board.archive);
    const hasArchive = Boolean(
      board.archive && board.archive.entries.length > 0,
    );
    const key = `ready:${conflict ? "1" : "0"}:${hasArchive ? "1" : "0"}`;
    if (key !== surfaceKey) {
      const children: HTMLElement[] = [];
      if (conflict) children.push(banner);
      children.push(boardRow);
      if (hasArchive) children.push(archiveHandle.element);
      setSurface(key, children);
    }
  };

  effect(
    () => {
      refreshDnd();
    },
    { store: disposables },
  );
  effect(
    () => {
      sync();
    },
    { store: disposables },
  );

  containerEl.replaceChildren(root);
  refreshDnd();
  sync();

  return {
    element: root,
    getViewState() {
      return {
        type: "kanban",
        boardScrollLeft: boardHandle?.getScrollLeft() ?? 0,
      };
    },
    updateViewState(state) {
      if (destroyed) return;
      const scrollLeft = readScrollLeft(state);
      if (scrollLeft === null) return;
      if (boardHandle) boardHandle.setScrollLeft(scrollLeft);
      else pendingScrollLeft = scrollLeft;
    },
    onShow() {
      if (!destroyed) root.dataset.viewVisible = "true";
    },
    onHide() {
      if (!destroyed) root.dataset.viewVisible = "false";
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposables.dispose();
      dnd.destroy();
      boardHandle?.destroy();
      boardHandle = null;
      archiveHandle.destroy();
      settingsHandle.destroy();
      keepBtn.destroy();
      reloadBtn.destroy();
      root.remove();
    },
  };
}
