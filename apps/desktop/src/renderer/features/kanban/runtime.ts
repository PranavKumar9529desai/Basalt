/**
 * Boot-safe runtime entry (ADR-0150): pure kanban board/dnd controller and
 * activation. React views, drag hooks, and endpoint persistence stay behind
 * the lazy `index.ts` entry.
 */
import {
  createKanbanRuntimeController,
  type KanbanRuntimeController,
  type KanbanRuntimeOptions,
  type KanbanRuntimeSnapshot,
} from "./lib/kanbanRuntime";
import type { Card, KanbanBoard } from "./types";
import type { Items } from "./lib/dnd";

export type {
  KanbanParsePreviewPort,
  KanbanRuntimeController,
  KanbanRuntimeOptions,
  KanbanRuntimeSnapshot,
} from "./lib/kanbanRuntime";

export interface KanbanRuntimeActivation {
  readonly id: "kanban";
  readonly name: "kanban";
  readonly controller: KanbanRuntimeController;
  getBoard(): KanbanBoard | null;
  setBoard(board: KanbanBoard | null): void;
  getSnapshot(): KanbanRuntimeSnapshot;
  addCard(
    laneIndex: number,
    card: Card,
    position?: "append" | "prepend",
  ): KanbanBoard | null;
  toggleCard(laneIndex: number, entryIndex: number): KanbanBoard | null;
  moveCard(
    fromLaneIndex: number,
    fromEntryIndex: number,
    toLaneIndex: number,
    toEntryIndex: number,
  ): KanbanBoard | null;
  archiveCard(laneIndex: number, entryIndex: number): KanbanBoard | null;
  buildItems(): Items;
  parsePreview(content: string): Promise<KanbanBoard | undefined>;
  reset(): void;
  dispose(): void;
}

export interface KanbanRuntimeDescriptor {
  readonly id: "kanban";
  readonly name: "kanban";
  activate(options?: KanbanRuntimeOptions): KanbanRuntimeActivation;
}

export function activateKanbanRuntime(
  options?: KanbanRuntimeOptions,
): KanbanRuntimeActivation {
  const controller = createKanbanRuntimeController(options);
  return {
    id: "kanban",
    name: "kanban",
    controller,
    getBoard: () => controller.getBoard(),
    setBoard: (board) => controller.setBoard(board),
    getSnapshot: () => controller.getSnapshot(),
    addCard: (laneIndex, card, position) =>
      controller.addCard(laneIndex, card, position),
    toggleCard: (laneIndex, entryIndex) =>
      controller.toggleCard(laneIndex, entryIndex),
    moveCard: (fromLaneIndex, fromEntryIndex, toLaneIndex, toEntryIndex) =>
      controller.moveCard(
        fromLaneIndex,
        fromEntryIndex,
        toLaneIndex,
        toEntryIndex,
      ),
    archiveCard: (laneIndex, entryIndex) =>
      controller.archiveCard(laneIndex, entryIndex),
    buildItems: () => controller.buildItems(),
    parsePreview: (content) => controller.parsePreview(content),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const kanbanRuntimeDescriptor: KanbanRuntimeDescriptor = Object.freeze({
  id: "kanban",
  name: "kanban",
  activate: activateKanbanRuntime,
});
