import { EditorView } from "@codemirror/view";
import {
  type ContextMenuState,
  clearEditorCaches,
  refreshBlockWidgets,
  requestPreviewRebuild,
} from "@workspace/editor";
import { useKeybindingService } from "@workspace/keybindings";
import { type ViewProps, useViewServices } from "@workspace/views";
import { useCallback, useEffect, useRef, useState } from "react";

import { useLatestRef } from "./useLatestRef";
import { useNoteIO } from "./useNoteIO";
import {
  EditorController,
  type EditorControllerOptions,
} from "../lib/controller";
import { decideReconcileAction } from "../lib/reconcile";
import { editorControllerRegistry } from "../lib/registry";
import { useActiveNoteStore, useTableCursorStore } from "../store";

/**
 * Orchestrates the Markdown editor leaf: constructs the controller once,
 * carries the few bits of true React state (context menu, conflict banner,
 * the live EditorView handle), and wires the effects that trigger off tab
 * changes and window lifecycle.
 *
 * The typing hot path must never touch React — the controller owns the
 * update listener and all per-tab caches; this hook only observes tab-level
 * events (switch, close, blur, unmount, external file change).
 */
export function useEditor(tab: ViewProps["tab"], paneId: ViewProps["paneId"]) {
  const services = useViewServices();
  const io = useNoteIO();
  const keybindingService = useKeybindingService();

  const [menuState, setMenuState] = useState<ContextMenuState | null>(null);
  const [conflict, setConflict] = useState(false);
  const [view, setView] = useState<EditorView | null>(null);
  const tabRef = useLatestRef(tab);
  const servicesRef = useLatestRef(services);
  const ioRef = useLatestRef(io);
  const viewRef = useLatestRef(view);
  // Backlinks refresh is debounced so rapid tab-switches coalesce into one
  // refresh AND the (O(vault)) get_backlinks invoke never lands in the note
  // open's critical path — it fires after the first frame, not during it.
  const backlinksTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Constructed once per mount. Re-construction on every render would
  // rebuild the extension list, and every EditorState created after that
  // MUST share the exact same extensions (CM rethrows otherwise).
  // The tab argument is the mount-time tab — the controller re-targets via
  // setCurrentTab on every subsequent tab change, so fresh tabs are never
  // read from this initial value.
  const controllerRef = useRef<EditorController | null>(null);
  if (!controllerRef.current) {
    const options: EditorControllerOptions = {
      paneId,
      io,
      services,
      keybindingService,
      currentTab: tab,
      setContextMenuState: setMenuState,
      onStatus: io.setStatus,
      onTableCursorChange: useTableCursorStore.getState().setTableCursor,
    };
    controllerRef.current = new EditorController(options);
  }
  const controller = controllerRef.current;

  // Register this pane's controller in the global registry for the app's
  // lifetime of the pane. Global commands/actions resolve the active pane's
  // controller at EXECUTION time from here — never capture a per-pane
  // controller in a closure registered elsewhere. Unregister is keyed by
  // paneId, so an unmounting pane can only ever remove its own entry.
  useEffect(() => {
    editorControllerRegistry.register(paneId, controller);
    return () => editorControllerRegistry.unregister(paneId);
  }, [paneId, controller]);

  // Tab changes: capture the outgoing tab's scroll, flush its unsaved
  // edits, then show the new tab (cached state or disk read).
  useEffect(() => {
    const t = tabRef.current;

    // The outgoing document's edits are flushed by `showTab` itself (it writes
    // the document it is leaving, keyed by that document). Flushing here as
    // well launched a second, racing write of the same path.

    controller.setCurrentTab(t);

    useActiveNoteStore
      .getState()
      .setActiveNote({ path: t.path, name: t.title });
    // Deferred above (see comment on backlinksTimerRef): the refresh must not
    // share the open window with the read invoke — sync commands serialize on
    // Tauri's main thread.
    if (backlinksTimerRef.current) clearTimeout(backlinksTimerRef.current);
    backlinksTimerRef.current = setTimeout(() => {
      backlinksTimerRef.current = null;
      void ioRef.current.refreshBacklinks(t.path);
    }, 300);
    void controller.showTab(t);
    return () => {
      if (backlinksTimerRef.current) {
        clearTimeout(backlinksTimerRef.current);
        backlinksTimerRef.current = null;
      }
    };
  }, [tab.id, tab.path, tab.line, controller, tabRef, ioRef]);

  const handleReady = useCallback(
    (view: EditorView) => {
      setView(view);
      controller.setView(view);
    },
    [controller],
  );

  // Prune per-tab caches when tabs close. Without this, closed tabs'
  // EditorStates (full documents + undo history) linger until remount.
  // Dirty tabs flush-save BEFORE their state is dropped: closeTab(force)
  // doesn't save, and the autosave timer only covers the active tab.
  useEffect(() => {
    return servicesRef.current.onTabStructureChanged(() => {
      void controller.prune();
    });
  }, [servicesRef, controller]);

  // Window blur: flush the active tab's edits so focus loss never strands
  // work the autosave timer hadn't reached yet.
  useEffect(() => {
    const onBlur = () => {
      const t = tabRef.current;
      if (t) controller.flushIfDirty(t.id);
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [controller, tabRef]);

  // Unmount: stop timers and flush any remaining unsaved edits — a forced
  // close must never lose the user's work.
  useEffect(
    () => () => {
      if (backlinksTimerRef.current) clearTimeout(backlinksTimerRef.current);
      const t = tabRef.current;
      if (t) controller.flushIfDirty(t.id);
      controller.destroy();
    },
    [controller, tabRef],
  );

  // External file-change reconciliation. With self-write suppression in
  // Rust, events reaching this handler are external by contract — but the
  // content diff remains the only arbiter (vim FileChangedShell model):
  // duplicate OS events, marker misses, or no-op touches must never surface
  // as conflicts or destroy undo history.
  useEffect(() => {
    if (!servicesRef.current.onFileChanged) return;
    return servicesRef.current.onFileChanged(async (batch) => {
      clearEditorCaches();
      refreshBlockWidgets();
      if (viewRef.current) requestPreviewRebuild(viewRef.current);

      // Every externally written document invalidates this pane's cached copy,
      // so activating its tab re-reads instead of serving bytes that no longer
      // match the file. Dirty copies are kept — the conflict path below owns
      // that decision, and discarding them would lose edits.
      for (const changedPath of batch.paths) {
        controller.invalidateDocumentPath(changedPath);
      }

      const active = tabRef.current;
      if (!active || !batch.paths.has(active.path)) return;

      const change = batch.changes.find((c) => c.path === active.path);
      if (!change) return;

      if (change.kind === "deleted") {
        ioRef.current.setStatus("! The open file was deleted from disk.");
        io.setSaveStatus("conflict");
        return;
      }

      let diskText: string;
      try {
        diskText = await ioRef.current.readFile(active.path);
      } catch (err) {
        console.error("[EditorView] reconcile read failed:", err);
        return;
      }

      const currentDoc = controller.getCachedDocText(active.id);
      const action = decideReconcileAction(
        currentDoc,
        diskText,
        controller.isDirty(active.id),
      );

      if (action === "ignore") return;
      if (action === "conflict") {
        setConflict(true);
        ioRef.current.setStatus(
          "! File changed externally. Save or discard your changes.",
        );
        return;
      }
      // clean → reload from disk (the controller resets save status).
      await controller.reloadActiveFromDisk();
      setConflict(false);
    });
  }, [controller, tabRef, ioRef, io, viewRef, servicesRef]);

  const handleKeepMine = useCallback(() => {
    const t = tabRef.current;
    if (!t) return;
    setConflict(false);
    void controller.saveTab(t.id);
  }, [controller, tabRef]);

  const handleDiscard = useCallback(async () => {
    await controller.reloadActiveFromDisk();
    setConflict(false);
  }, [controller]);

  return {
    controller,
    io,
    services,
    view,
    menuState,
    setMenuState,
    conflict,
    handleReady,
    handleKeepMine,
    handleDiscard,
  };
}
