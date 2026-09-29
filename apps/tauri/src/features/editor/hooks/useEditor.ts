import { EditorView } from "@codemirror/view";
import { listen } from "@tauri-apps/api/event";
import {
  type ContextMenuState,
  clearEditorCaches,
  refreshBlockWidgets,
  requestPreviewRebuild,
} from "@workspace/editor";
import { useKeybindingService } from "@workspace/keybindings";
import { type LeafProps, useLeafServices } from "@workspace/views";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FileChangeEvent } from "../../vault/types";
import { useLatestRef } from "./useLatestRef";
import { useNoteIO } from "./useNoteIO";
import { useTableCursorStore } from "../store/tableCursor";
import {
  EditorController,
  type EditorControllerOptions,
} from "../lib/controller";
import { decideReconcileAction } from "../lib/reconcile";
import { editorControllerRegistry } from "../lib/registry";
import { useActiveNoteStore } from "../store/activeNote";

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
export function useEditor(tab: LeafProps["tab"], paneId: LeafProps["paneId"]) {
  const services = useLeafServices();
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
    const view_ = controller.getView();

    // Outgoing tab (still held by the controller from the previous run),
    // if different from the incoming one — flush its edits before the
    // autosave timer gets re-scheduled for the new tab.
    const prev = controller.activeTab();
    if (prev && prev.id !== t.id && view_) {
      controller.flushIfDirty(prev.id);
    }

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
    }, 200);
    void controller.showTab(t);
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
    return servicesRef.current.onTabStructureChanged(() => controller.prune());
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
  //   disk == doc        → echo / no-op → ignore
  useEffect(() => {
    const unlistenPromise = listen<FileChangeEvent>(
      "vault://file-changed",
      async (event) => {
        const { path: changedPath, kind } = event.payload;
        // Any external vault change can alter DQL + task query results
        // regardless of which file changed — drop the vault-data widget caches
        // (fresh mounts must not serve stale data) and refresh every live
        // widget IN PLACE so open blocks show fresh results immediately. (Tasks
        // results also change when a row toggle writes back via IPC; the widget
        // re-fetches itself — no decoration rebuild needed.)
        //
        clearEditorCaches();
        refreshBlockWidgets();
        if (viewRef.current) requestPreviewRebuild(viewRef.current);
        const active = tabRef.current;
        if (!active || changedPath !== active.path) return;

        if (kind === "deleted") {
          ioRef.current.setStatus("! The open file was deleted from disk.");
          io.setSaveStatus("conflict");
          return;
        }

        let diskText: string;
        try {
          diskText = await ioRef.current.readFile(changedPath);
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
      },
    );

    return () => {
      // If listen() itself rejected there is nothing to unlisten.
      unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [controller, tabRef, ioRef, io, viewRef]);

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
