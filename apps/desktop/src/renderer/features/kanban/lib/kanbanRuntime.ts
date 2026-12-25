import {
  addCard as addCardToBoard,
  addLane as addLaneToBoard,
  archiveCard as archiveCardInBoard,
  cardAt,
  cardCount,
  createCard,
  deleteArchivedCard as deleteArchivedCardInBoard,
  displayTitle,
  moveCard as moveCardInBoard,
  moveLane as moveLaneInBoard,
  removeCard as removeCardInBoard,
  removeLane as removeLaneInBoard,
  renameLane as renameLaneInBoard,
  restoreArchivedCard as restoreArchivedCardInBoard,
  selectContinuationLines,
  toggleCard as toggleCardInBoard,
  updateCardTitle as updateCardTitleInBoard,
} from "./board";
import {
  buildItems,
  buildSnapshot,
  cardId,
  commitDrop as commitDropOnSnapshot,
  findLaneOf,
  insertCardInto,
  isLaneId,
  laneIndexFromId,
  resolveLaneCards,
  type DragSnapshot,
  type Items,
} from "./dnd";
import type { Card, KanbanBoard, LaneEntry } from "../types";

export interface KanbanRuntimeOptions {
  board?: KanbanBoard | null;
  parsePreviewPort?: KanbanParsePreviewPort;
}

export interface KanbanParsePreviewPort {
  parsePreview(content: string): Promise<KanbanBoard>;
}

export interface KanbanRuntimeSnapshot {
  readonly hasBoard: boolean;
  readonly laneCount: number;
  readonly cardCount: number;
}

export function emptyKanbanBoard(): KanbanBoard {
  return {
    frontmatter: null,
    prelude: [],
    lanes: [],
    archive: null,
    settings: null,
    trailing_raw: [],
    trailing_newline: false,
  };
}

/**
 * Vault-scoped pure kanban controller: board mutations, archive handling,
 * drag id/layout resolution, and continuation-line selection. React views,
 * drag hooks, and endpoint persistence stay behind the lazy `index.ts` entry.
 */
export class KanbanRuntimeController {
  private board: KanbanBoard | null;
  private readonly parsePreviewPort: KanbanParsePreviewPort | undefined;
  private disposed = false;

  constructor(options: KanbanRuntimeOptions = {}) {
    this.board = options.board ?? null;
    this.parsePreviewPort = options.parsePreviewPort;
  }

  private get active(): boolean {
    return !this.disposed;
  }

  getBoard(): KanbanBoard | null {
    return this.board;
  }

  setBoard(board: KanbanBoard | null): void {
    if (!this.active) return;
    this.board = board;
  }

  getSnapshot(): KanbanRuntimeSnapshot {
    const lanes = this.board?.lanes ?? [];
    return {
      hasBoard: this.board !== null,
      laneCount: lanes.length,
      cardCount: lanes.reduce((total, lane) => total + cardCount(lane.entries), 0),
    };
  }

  private mutate(
    mutateBoard: (board: KanbanBoard) => KanbanBoard,
  ): KanbanBoard | null {
    if (!this.active || !this.board) return this.board;
    this.board = mutateBoard(this.board);
    return this.board;
  }

  createCard(title: string): Card {
    return createCard(title);
  }

  cardAt(entries: LaneEntry[], entryIndex: number): Card | null {
    return cardAt(entries, entryIndex);
  }

  displayTitle(card: Card): string {
    return displayTitle(card);
  }

  selectContinuationLines(
    lines: string[],
    query: string,
    maxLines: number,
  ): { visible: string[]; hiddenCount: number } {
    return selectContinuationLines(lines, query, maxLines);
  }

  addCard(
    laneIndex: number,
    card: Card,
    position: "append" | "prepend" = "append",
  ): KanbanBoard | null {
    return this.mutate((board) =>
      addCardToBoard(board, laneIndex, card, position),
    );
  }

  toggleCard(laneIndex: number, entryIndex: number): KanbanBoard | null {
    return this.mutate((board) =>
      toggleCardInBoard(board, laneIndex, entryIndex),
    );
  }

  updateCardTitle(
    laneIndex: number,
    entryIndex: number,
    title: string,
  ): KanbanBoard | null {
    return this.mutate((board) =>
      updateCardTitleInBoard(board, laneIndex, entryIndex, title),
    );
  }

  removeCard(laneIndex: number, entryIndex: number): KanbanBoard | null {
    return this.mutate((board) =>
      removeCardInBoard(board, laneIndex, entryIndex),
    );
  }

  moveCard(
    fromLaneIndex: number,
    fromEntryIndex: number,
    toLaneIndex: number,
    toEntryIndex: number,
  ): KanbanBoard | null {
    return this.mutate((board) =>
      moveCardInBoard(
        board,
        fromLaneIndex,
        fromEntryIndex,
        toLaneIndex,
        toEntryIndex,
      ),
    );
  }

  renameLane(laneIndex: number, title: string): KanbanBoard | null {
    return this.mutate((board) =>
      renameLaneInBoard(board, laneIndex, title),
    );
  }

  addLane(title = "New lane"): KanbanBoard | null {
    return this.mutate((board) => addLaneToBoard(board, title));
  }

  moveLane(from: number, to: number): KanbanBoard | null {
    return this.mutate((board) => moveLaneInBoard(board, from, to));
  }

  removeLane(laneIndex: number): KanbanBoard | null {
    return this.mutate((board) => removeLaneInBoard(board, laneIndex));
  }

  archiveCard(laneIndex: number, entryIndex: number): KanbanBoard | null {
    return this.mutate((board) =>
      archiveCardInBoard(board, laneIndex, entryIndex),
    );
  }

  deleteArchivedCard(entryIndex: number): KanbanBoard | null {
    return this.mutate((board) =>
      deleteArchivedCardInBoard(board, entryIndex),
    );
  }

  restoreArchivedCard(
    entryIndex: number,
    toLaneIndex = 0,
  ): KanbanBoard | null {
    return this.mutate((board) =>
      restoreArchivedCardInBoard(board, entryIndex, toLaneIndex),
    );
  }

  laneIndexFromId(id: string): number {
    return laneIndexFromId(id);
  }

  isLaneId(id: string): boolean {
    return isLaneId(id);
  }

  cardId(card: Card, laneIndex: number, entryIndex: number): string {
    return cardId(card, laneIndex, entryIndex);
  }

  buildItems(): Items {
    return buildItems(this.board);
  }

  buildSnapshot(): DragSnapshot | null {
    return buildSnapshot(this.board);
  }

  resolveLaneCards(cardIds: readonly string[]) {
    return this.board ? resolveLaneCards(this.board, cardIds) : [];
  }

  findLaneOf(items: Items, id: string): string | null {
    return findLaneOf(items, id);
  }

  insertCardInto(
    cards: string[],
    activeId: string,
    overId: string,
    below: boolean,
  ): string[] {
    return insertCardInto(cards, activeId, overId, below);
  }

  commitDrop(
    snapshot: DragSnapshot,
    items: Items,
    activeId: string,
    overId: string,
  ): void {
    if (!this.active) return;
    commitDropOnSnapshot(snapshot, items, activeId, overId, (mutate) => {
      if (!this.active || !this.board) return;
      this.board = mutate(this.board);
    });
  }

  async parsePreview(content: string): Promise<KanbanBoard | undefined> {
    if (!this.active || !this.parsePreviewPort) return undefined;
    const board = await this.parsePreviewPort.parsePreview(content);
    if (!this.active) return undefined;
    this.board = board;
    return board;
  }

  reset(): void {
    if (!this.active) return;
    this.board = null;
  }

  dispose(): void {
    if (!this.active) return;
    this.disposed = true;
    this.board = null;
  }
}

export function createKanbanRuntimeController(
  options?: KanbanRuntimeOptions,
): KanbanRuntimeController {
  return new KanbanRuntimeController(options);
}
