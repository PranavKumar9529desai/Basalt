import { EditorView } from "@codemirror/view";
import {
  type ContextMenuState,
  MERMAID_APPEARANCE_EVENT,
  clearDrawingSvgCache,
  invalidateBlockWidgets,
  requestPreviewRebuild,
} from "@workspace/editor";
import { useKeybindingService } from "@workspace/keybindings/react";
import { useEventListener } from "@workspace/utils/react";
import { afterPaint } from "@workspace/ui/lib/afterPaint";
import { type FileChangeBatch, type ViewProps } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { mergePendingBatches } from "./pendingBatches";
import { useLatestRef } from "./useLatestRef";
import { useNoteIO } from "./useNoteIO";
import {
  EditorController,
  type EditorControllerOptions,
} from "../lib/controller";
import { readNotePayload } from "../lib/controller/saveCas";
import { decideReconcileAction } from "../lib/reconcile";
import { scheduleBufferInvalidation } from "../lib/controller/bufferInvalidation";
import { getEditorControllerRegistry } from "../lib/registry";
import { useTableCursorStore } from "../store";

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
export function useEditor(
  tab: ViewProps["tab"],
  leafId: ViewProps["leafId"],
  leaf?: ViewProps["leaf"],
) {
  const services = useViewServices();
  const io = useNoteIO(
    services.getPastePolicy,
    services.refreshVaultTree,
    services.getActiveNote,
  );
  const keybindingService = useKeybindingService();

  const [menuState, setMenuState] = useState<ContextMenuState | null>(null);
  const [conflict, setConflict] = useState(false);
  const [view, setView] = useState<EditorView | null>(null);
  const [loadedPath, setLoadedPath] = useState<string | null>(null);
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const tabRef = useLatestRef(tab);
  const servicesRef = useLatestRef(services);
  const ioRef = useLatestRef(io);
  const viewRef = useLatestRef(view);

  // Constructed once per mount. Re-construction on every render would
  // rebuild the extension list, and every EditorState created after that
  // MUST share the exact same extensions (CM rethrows otherwise).
  // The tab argument is the mount-time tab — the controller re-targets via
  // setCurrentTab on every subsequent tab change, so fresh tabs are never
  // read from this initial value.
  const controllerRef = useRef<EditorController | null>(null);
  if (!controllerRef.current) {
    const options: EditorControllerOptions = {
      leafId,
      io,
      services,
      keybindingService,
      currentTab: tab,
      setContextMenuState: setMenuState,
      onStatus: io.setStatus,
      onConflictChange: setConflict,
      onTableCursorChange: useTableCursorStore.getState().setTableCursor,
      onDocumentReady: (path) => {
        setFailedPath(null);
        setLoadedPath(path);
      },
      onDocumentLoadError: (path) => {
        setFailedPath(path);
      },
      // Read lazily: a stale capture would keep widgets querying a partial
      // index for the pane's whole lifetime.
      isIndexing: () => services.isIndexing?.() ?? false,
    };
    controllerRef.current = new EditorController(options);
  }
  const controller = controllerRef.current;

  // External-change freshness (ADR-0140 decisions 8/29): batches arrive on
  // the external-only typed event, relevance is checked before any global
  // invalidation, and an inactive leaf defers the reconcile work — read,
  // reload, widget/preview rebuild — coalesced into one catch-up on
  // activation instead of repeating it per batch on a hidden view.
  const pendingExternalRef = useRef<FileChangeBatch | null>(null);
  const pendingGlobalInvalidationRef = useRef(false);
  const lifecycleRef = useRef({ disposed: false, mounted: false });

  const isLeafActiveNow = useCallback(
    () => servicesRef.current.isActiveEditorLeaf?.(leafId) ?? true,
    [leafId, servicesRef],
  );

  // Targeted per-path cache drops are cheap and keep this pane's cached
  // copies honest even while inactive; they are not the global
  // invalidation the relevance gate below protects.
  const invalidateCachedPaths = useCallback(
    (batch: FileChangeBatch) => {
      const openPaths = servicesRef.current.getOpenTabPaths?.();
      for (const changedPath of batch.paths) {
        if (openPaths && !openPaths.has(changedPath)) continue;
        // A leased document is reconciled by the authority (probe, adopt or
        // conflict); dropping its cached state would make the next apply
        // look refused.
        if (controller.hasLease?.(changedPath)) continue;
        controller.invalidateDocumentPath(changedPath);
      }
    },
    [controller, servicesRef],
  );

  // Reconcile one relevant external batch against the active tab. The
  // caller has already relevance-gated (batch touches the active path or
  // is truncated) and confirmed this pane is active; the content diff
  // remains the arbiter for reload-vs-ignore-vs-conflict.
  const reconcileExternalBatch = useCallback(
    async (batch: FileChangeBatch): Promise<void> => {
      const active = tabRef.current;
      if (!active) return;
      const truncated = batch.truncated === true;
      if (!truncated && !batch.paths.has(active.path)) return;

      // Drawing SVGs are cached by path until cleared: an externally edited
      // `.excalidraw` file would otherwise keep rendering the old picture for
      // the rest of the session.
      clearDrawingSvgCache();
      const activeView = viewRef.current;
      if (activeView) {
        invalidateBlockWidgets(activeView);
        requestPreviewRebuild(activeView);
      }
      if (truncated) controller.invalidateDocumentPath(active.path);

      // A leased document is reconciled by the canonical authority (one
      // shared baseline, conflict broadcast, fail-closed reload); this hook
      // only keeps the pane's global invalidation above.
      if (controller.hasLease?.(active.path)) return;

      const change =
        batch.changes.find((c) => c.path === active.path) ??
        (truncated ? { path: active.path, kind: "modified" as const } : null);
      if (!change) return;

      if (change.kind === "deleted") {
        controller.setConflictState(
          active.path,
          true,
          "! The open file was deleted from disk.",
        );
        return;
      }

      let diskPayload: { content: string; rev?: string };
      try {
        diskPayload = await readNotePayload(ioRef.current, active.path);
      } catch (err) {
        console.error("[EditorView] reconcile read failed:", err);
        return;
      }

      // The active tab changed or the editor unmounted while the read above
      // was pending; the loaded payload belongs to the previous tab/session.
      const latest = tabRef.current;
      if (
        lifecycleRef.current.disposed ||
        !latest ||
        latest.id !== active.id ||
        latest.path !== active.path
      ) {
        return;
      }

      const currentDoc = controller.getCachedDocText(active.id);
      const action = decideReconcileAction(
        currentDoc,
        diskPayload.content,
        controller.isDirty(active.id),
      );

      if (action === "ignore") {
        if (diskPayload.rev !== undefined) {
          controller.syncBaselineRev(active.path, diskPayload.rev);
        }
        return;
      }
      if (action === "conflict") {
        controller.setConflictState(
          active.path,
          true,
          "! File changed externally. Keep mine, discard, or save a conflict copy.",
        );
        return;
      }
      // clean → reload from disk (the controller resets save status).
      await controller.reloadActiveFromDisk();
    },
    [controller, ioRef, tabRef, viewRef],
  );

  // Activation catch-up: run the coalesced deferred work exactly once.
  // Pending refs are drained synchronously so a second trigger (workspace
  // change + tab layout effect) cannot double-run the same catch-up.
  const flushPendingExternal = useCallback(async (): Promise<void> => {
    if (lifecycleRef.current.disposed || !isLeafActiveNow()) return;
    const pendingBatch = pendingExternalRef.current;
    pendingExternalRef.current = null;
    const pendingGlobal = pendingGlobalInvalidationRef.current;
    pendingGlobalInvalidationRef.current = false;
    if (pendingBatch) {
      await reconcileExternalBatch(pendingBatch);
      return;
    }
    if (pendingGlobal) {
      const activeView = viewRef.current;
      if (activeView) {
        invalidateBlockWidgets(activeView);
        requestPreviewRebuild(activeView);
      }
    }
  }, [isLeafActiveNow, reconcileExternalBatch, viewRef]);

  // Register this leaf's controller in the global registry for the leaf's
  // lifetime. Global commands/actions resolve the active leaf's controller
  // at EXECUTION time from here — never capture a per-leaf controller in a
  // closure registered elsewhere. Unregister is keyed by leafId, so an
  // unmounting leaf can only ever remove its own entry.
  useEffect(() => {
    const sub = getEditorControllerRegistry()?.register(leafId, controller);
    return () => sub?.dispose();
  }, [leafId, controller]);

  // Tab changes: capture the outgoing tab's scroll, flush its unsaved
  // edits, then show the new tab (cached state or disk read).
  // Run in layout effect so showTab starts synchronously at DOM commit,
  // rather than waiting for passive effect queue flush (~9ms delay).
  useLayoutEffect(() => {
    const t = tabRef.current;
    controller.setCurrentTab(t);
    void controller.showTab(t);
    // A tab switch is an activation: drain any external-change catch-up
    // deferred while this leaf was inactive (no-op when nothing pending).
    void flushPendingExternal();
  }, [tab.id, tab.path, tab.line, controller, tabRef, flushPendingExternal]);

  const handleReady = useCallback(
    (view: EditorView) => {
      setView(view);
      controller.setView(view);
    },
    [controller],
  );

  // Prune per-tab caches when tabs close. Without this, closed tabs'
  // EditorStates (full documents + undo history) linger until remount.
  // The prune runs off the click frame so closing stays instant.
  useEffect(() => {
    return servicesRef.current.onTabStructureChanged(() => {
      setTimeout(() => {
        void controller.prune();
      }, 0);
    });
  }, [servicesRef, controller]);

  // Leaf-local activation: catch up deferred external work and remeasure
  // CodeMirror after the leaf becomes visible, once the frame has painted.
  useEffect(() => {
    const scheduleVisibleCatchUp = () => {
      afterPaint(() => {
        if (lifecycleRef.current.disposed) return;
        const activeView = viewRef.current;
        if (activeView && typeof activeView.requestMeasure === "function") {
          activeView.requestMeasure();
        }
        void flushPendingExternal();
      });
    };
    if (leaf?.onDidBecomeVisible) {
      const subscription = leaf.onDidBecomeVisible(scheduleVisibleCatchUp);
      return () => {
        if (typeof subscription === "function") subscription();
        else subscription?.dispose();
      };
    }
    if (leaf?.onDidChangeVisibility) {
      const subscription = leaf.onDidChangeVisibility(() => {
        if (leaf.isVisible?.()) scheduleVisibleCatchUp();
      });
      return () => {
        if (typeof subscription === "function") subscription();
        else subscription?.dispose();
      };
    }
    return;
  }, [leaf, flushPendingExternal, viewRef]);

  // Link classification (note vs folder) is baked into the live-preview
  // decorations. The tree index is replaced when notes/folders are created,
  // renamed, or moved — folder creation is self-write-suppressed in Rust, so
  // no file-change event fires — and without this rebuild a freshly created
  // folder link would keep note styling until the next edit. Data-backed
  // widgets (task queries, DQL) also need a refetch: the tree is what their
  // results are drawn from.
  useEffect(() => {
    const subscribe = servicesRef.current.onVaultTreeChanged;
    if (!subscribe) return;
    return subscribe(() => {
      // Inactive leaves defer the rebuild to activation (one coalesced
      // catch-up) instead of refetching data-backed widgets per tree flip.
      if (!isLeafActiveNow()) {
        pendingGlobalInvalidationRef.current = true;
        return;
      }
      const activeView = viewRef.current;
      if (!activeView) return;
      invalidateBlockWidgets(activeView);
      requestPreviewRebuild(activeView);
    });
  }, [servicesRef, viewRef, isLeafActiveNow]);

  // Indexing completion: the kernel defers every data-backed widget's fetch
  // while `isIndexing` is true (it would query a half-built index), and the
  // store flips the flag off the moment the index is usable. Nothing else
  // tells the mounted query widgets to retry, so a note opened during a cold
  // boot would sit on "Loading query…" until the next edit. The subscription
  // is per-pane through the services seam — features/editor must not reach
  // into features/vault.
  useEffect(() => {
    const subscribe = servicesRef.current.onIndexingSettled;
    if (!subscribe) return;
    return subscribe(() => {
      if (!isLeafActiveNow()) {
        pendingGlobalInvalidationRef.current = true;
        return;
      }
      const activeView = viewRef.current;
      if (!activeView) return;
      invalidateBlockWidgets(activeView);
    });
  }, [servicesRef, viewRef, isLeafActiveNow]);

  // Theme / diagram-appearance changes cannot reach a widget through the
  // editor state (the theme is read from the DOM at build time), so the app
  // broadcasts an event and every pane rebuilds: the widget identity includes
  // the resolved theme/trust, which remounts the diagram instead of leaving a
  // stale SVG behind. No invalidation here — that would re-run every mounted
  // task/DQL query, which a theme change cannot affect.
  useEventListener(document, MERMAID_APPEARANCE_EVENT, () => {
    const activeView = viewRef.current;
    if (activeView) requestPreviewRebuild(activeView);
  });

  // Window blur: flush the active tab's edits so focus loss never strands
  // work the autosave timer hadn't reached yet.
  useEventListener(window, "blur", () => {
    const t = tabRef.current;
    if (t) controller.flushIfDirty(t.id);
  });

  // Unmount: table the dirty buffer aside and run the prune/save off-frame;
  // a failed save keeps the controller (and its lease) alive. A StrictMode
  // remount cancels the deferred teardown via the mounted flag.
  useEffect(() => {
    const lifecycle = lifecycleRef.current;
    lifecycle.mounted = true;
    return () => {
      lifecycle.mounted = false;
      setTimeout(() => {
        if (lifecycle.mounted) return;
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- tabRef mirrors the latest tab and is read at unmount to flush it
        const t = tabRef.current;
        if (t) controller.flushIfDirty(t.id);
        void controller.prune().finally(() => {
          if (lifecycle.mounted) return;
          const remainingDirty =
            typeof controller.getDirtyDocPaths === "function"
              ? controller.getDirtyDocPaths().length
              : 0;
          if (remainingDirty === 0) controller.destroy();
        });
      }, 0);
    };
  }, [controller, tabRef]);

  // External file-change reconciliation on the external-only typed event
  // (the viewServices seam subscribes `vault:external-changed`, so own
  // saves and app-origin mutations never reach this handler). Relevance
  // runs before any global invalidation: a batch that neither touches the
  // active tab nor is truncated causes no drawing-cache clear, widget
  // invalidation, preview rebuild, disk read, or reload here — only the
  // targeted cache drops for open paths above. A relevant batch on an
  // inactive leaf is deferred and coalesced; the content diff remains the
  // reload arbiter (vim FileChangedShell model) once it runs.
  useEffect(() => {
    if (!servicesRef.current.onFileChanged) return;
    const lifecycle = lifecycleRef.current;
    lifecycle.disposed = false;
    const unsubscribe = servicesRef.current.onFileChanged(async (batch) => {
      // Every externally written open document invalidates this pane's
      // cached copy, so activating its tab re-reads instead of serving
      // bytes that no longer match the file. Dirty copies are kept — the
      // reconcile path owns that decision, and discarding them would lose
      // edits.
      invalidateCachedPaths(batch);

      // Every externally changed path gets the same path-only embed
      // invalidation, even when it is not the active tab: a mounted embed of
      // that note in THIS pane refreshes. The kernel refreshes only the
      // widgets displaying the changed path. Structural changes still reach
      // the preview/tree invalidation below and through `onVaultTreeChanged`.
      const currentView = viewRef.current;
      for (const changedPath of batch.paths) {
        scheduleBufferInvalidation(currentView, changedPath);
      }

      const active = tabRef.current;
      if (!active) return;
      const truncated = batch.truncated === true;
      if (!truncated && !batch.paths.has(active.path)) return;

      if (!isLeafActiveNow()) {
        pendingExternalRef.current = mergePendingBatches(
          pendingExternalRef.current,
          batch,
        );
        return;
      }
      await reconcileExternalBatch(batch);
    });
    return () => {
      lifecycle.disposed = true;
      unsubscribe();
    };
  }, [
    servicesRef,
    tabRef,
    viewRef,
    invalidateCachedPaths,
    isLeafActiveNow,
    reconcileExternalBatch,
  ]);

  const handleKeepMine = useCallback(() => {
    const t = tabRef.current;
    if (!t) return;
    void controller.keepMine(t.id);
  }, [controller, tabRef]);

  const handleDiscard = useCallback(async () => {
    await controller.reloadActiveFromDisk();
  }, [controller]);

  const handleSaveConflictCopy = useCallback(async () => {
    const t = tabRef.current;
    if (!t) return;
    await controller.saveConflictCopy(t.id);
  }, [controller, tabRef]);

  return {
    controller,
    io,
    services,
    view,
    loadedPath,
    failedPath,
    menuState,
    setMenuState,
    conflict,
    handleReady,
    handleKeepMine,
    handleDiscard,
    handleSaveConflictCopy,
  };
}
