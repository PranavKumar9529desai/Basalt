import type { UseVaultMutationsReturn } from "../hooks/useVaultMutations";
import type { VaultNoteController } from "./types";

export interface CreateActionsDeps {
  deriveParentContext: () => { parentPath: string; depth: number };
  editor: VaultNoteController;
  mutations: UseVaultMutationsReturn;
  openFolder: (path: string) => void;
  refreshTree: () => Promise<void>;
}

export interface CreateActions {
  createNoteInstant: () => Promise<void>;
  createCanvasInstant: () => Promise<void>;
  createDrawingInstant: () => Promise<void>;
  createKanbanInstant: () => Promise<void>;
  createCalendarInstant: () => Promise<void>;
  startFolderInline: () => void;
}

/** Instant-create actions for the tree (note/canvas/drawing/folder) — every one
 * derives its destination from the focused/selected node, opens that folder,
 * and for notes loads the fresh file with the one-time title-rename flag. */
export function createCreateActions(deps: CreateActionsDeps): CreateActions {
  const { deriveParentContext, editor, mutations, openFolder, refreshTree } =
    deps;

  const createNoteInstant = async () => {
    const ctx = deriveParentContext();
    if (ctx.parentPath) openFolder(ctx.parentPath);
    const result = await mutations.createUntitledNote(
      ctx.parentPath || undefined,
    );
    if (!result) return;
    void editor.loadNote({
      name: result.name,
      path: result.path,
      renameOnOpen: true,
      mode: "tab",
    });
    await refreshTree();
  };

  const createCanvasInstant = async () => {
    const ctx = deriveParentContext();
    if (ctx.parentPath) openFolder(ctx.parentPath);
    const result = await mutations.createUntitledCanvas(
      ctx.parentPath || undefined,
    );
    if (!result) return;
    void editor.loadNote({
      name: result.name,
      path: result.path,
      renameOnOpen: true,
      mode: "tab",
      viewType: "canvas",
    });
    await refreshTree();
  };

  const createDrawingInstant = async () => {
    const ctx = deriveParentContext();
    if (ctx.parentPath) openFolder(ctx.parentPath);
    const result = await mutations.createUntitledDrawing(
      ctx.parentPath || undefined,
    );
    if (!result) return;
    void editor.loadNote({
      name: result.name,
      path: result.path,
      renameOnOpen: true,
      mode: "tab",
      viewType: "drawing",
    });
    await refreshTree();
  };

  const createKanbanInstant = async () => {
    const ctx = deriveParentContext();
    if (ctx.parentPath) openFolder(ctx.parentPath);
    const result = await mutations.createUntitledKanban(
      ctx.parentPath || undefined,
    );
    if (!result) return;
    void editor.loadNote({
      name: result.name,
      path: result.path,
      renameOnOpen: true,
      mode: "tab",
      viewType: "kanban",
    });
    await refreshTree();
  };

  const createCalendarInstant = async () => {
    const ctx = deriveParentContext();
    if (ctx.parentPath) openFolder(ctx.parentPath);
    const result = await mutations.createUntitledCalendar(
      ctx.parentPath || undefined,
    );
    if (!result) return;
    void editor.loadNote({
      name: result.name,
      path: result.path,
      renameOnOpen: true,
      mode: "tab",
      viewType: "calendar",
    });
    await refreshTree();
  };

  const startFolderInline = () => {
    const ctx = deriveParentContext();
    if (ctx.parentPath) openFolder(ctx.parentPath);
    mutations.createFolderInline(ctx);
  };

  return {
    createNoteInstant,
    createCanvasInstant,
    createDrawingInstant,
    createKanbanInstant,
    createCalendarInstant,
    startFolderInline,
  };
}
