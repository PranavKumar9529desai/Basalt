import { attachScrollHeader } from "@workspace/editor";
import { type ViewProps } from "@workspace/views";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { InlineTitle } from "./InlineTitle";
import { ConflictBanner } from "./ConflictBanner";
import { ContextMenu } from "./ContextMenu";
import { Host } from "./Host";
import { MarginOutlineRail } from "./MarginOutlineRail";
import { ScrollContainer } from "./ScrollContainer";
import { StatusLine } from "./StatusLine";
import { useEditor } from "../hooks/useEditor";
import { useRenameSignalStore } from "../store";

/**
 * Registered "markdown" view (ADR-011 Phase 2). One EditorView per session;
 * documents are swapped via setState() with a per-tab EditorState cache, so
 * undo history, cursor, and scroll survive tab switches. Typing never
 * re-renders React — the doc lives in CM6. Saves capture the doc from CM
 * state (debounced; a tab switch flushes the previous tab first). Word/char
 * stats are debounced, never O(n) per keystroke.
 *
 * A single CM6 view serves both edit and reading modes. Mode switching is
 * handled by reconfiguring a Compartment in the controller — scroll position
 * and undo history survive the transition natively.
 */
export function EditorView({ tab, leafId, leaf }: ViewProps) {
  const {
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
  } = useEditor(tab, leafId, leaf);
  const loading =
    !tab.path.startsWith("view://") && loadedPath !== tab.path && failedPath !== tab.path;
  const loadFailed =
    !tab.path.startsWith("view://") && loadedPath !== tab.path && failedPath === tab.path;

  // The title host lives inside CodeMirror's scroller (attachScrollHeader), so
  // it exists only after the view mounts. Holding it in state lets a portal
  // render into it — one reconciler, no secondary root to unmount.
  const [titleSlot, setTitleSlot] = useState<HTMLElement | null>(null);

  const renameEpoch = useRenameSignalStore((s) =>
    s.tabId === tab.id ? s.seq : 0,
  );

  const docRef = useRef({
    id: tab.id,
    path: tab.path,
    prevPath: tab.path,
  });
  if (docRef.current.id !== tab.id) {
    docRef.current = {
      prevPath: docRef.current.path,
      id: tab.id,
      path: tab.path,
    };
  } else if (docRef.current.path !== tab.path) {
    docRef.current = { ...docRef.current, path: tab.path };
  }
  useEffect(() => {
    const viewStates = services.viewStates;
    const providerTabId = tab.id;
    const reg = viewStates?.register(providerTabId, {
      getViewState: () => controller.captureCurrentViewState(),
    });
    return () => {
      const current = docRef.current;
      const targetPath =
        current.id !== providerTabId ? current.prevPath : current.path;
      viewStates?.harvestToPath(providerTabId, targetPath);
      reg?.dispose();
    };
  }, [controller, services.viewStates, tab.id]);

  useEffect(() => {
    if (!view) return;
    const slot = document.createElement("div");
    const cleanup = attachScrollHeader(view, slot);
    setTitleSlot(slot);
    return () => {
      setTitleSlot(null);
      cleanup();
    };
  }, [view]);

  useEffect(() => {
    if (!view) return;
    controller.setMode(tab.viewMode ?? "edit");
  }, [tab.viewMode, view, controller]);

  useEffect(() => {
    if (loading || loadFailed || !view) return;
    if (typeof view.requestMeasure === "function") view.requestMeasure();
  }, [loading, loadFailed, view]);

  return (
    <>
      {titleSlot &&
        createPortal(
          <InlineTitle
            key={tab.id}
            tab={tab}
            services={services}
            autoEdit={Boolean(tab.renameOnOpen)}
            renameEpoch={renameEpoch}
            onSubmit={controller.focusBodyFromTitle}
          />,
          titleSlot,
        )}
      {conflict && (
        <ConflictBanner
          onKeepMine={handleKeepMine}
          onDiscard={handleDiscard}
          onSaveConflictCopy={handleSaveConflictCopy}
        />
      )}
      {(loading || loadFailed) && (
        <div className="workspace-view-loading sat-type-compact">
          {loadFailed ? (io.status ?? "Unable to open note") : "Loading…"}
        </div>
      )}
      <ScrollContainer hidden={loading || loadFailed}>
        <Host
          initialState={controller.initialState}
          onReady={handleReady}
          className="min-h-0 flex-1"
        />
        <MarginOutlineRail view={view} />
      </ScrollContainer>
      {io.status && <StatusLine status={io.status} />}
      <ContextMenu
        menuState={menuState}
        onMenuStateChange={setMenuState}
        view={view}
      />
    </>
  );
}
