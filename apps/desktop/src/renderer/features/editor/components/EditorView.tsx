import { attachScrollHeader } from "@workspace/editor";
import { type ViewProps } from "@workspace/views";
import { useEffect, useState } from "react";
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
export function EditorView({ tab, leafId }: ViewProps) {
  const {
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
    handleSaveConflictCopy,
  } = useEditor(tab, leafId);

  // The title host lives inside CodeMirror's scroller (attachScrollHeader), so
  // it exists only after the view mounts. Holding it in state lets a portal
  // render into it — one reconciler, no secondary root to unmount.
  const [titleSlot, setTitleSlot] = useState<HTMLElement | null>(null);

  const renameEpoch = useRenameSignalStore((s) =>
    s.tabId === tab.id ? s.seq : 0,
  );

  useEffect(() => {
    return services.viewStates?.register(tab.id, {
      getViewState: () => controller.captureCurrentViewState(),
    }).dispose;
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
      <ScrollContainer>
        <Host
          initialState={controller.initialState}
          onReady={handleReady}
          className="min-h-0 flex-1"
        />
        <MarginOutlineRail view={view} tabId={tab.id} />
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
