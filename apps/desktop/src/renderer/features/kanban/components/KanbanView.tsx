/**
 * Native kanban leaf. Loads the board through `KanbanDocumentController`
 * (DocumentAuthority lease) and mounts the shared native surface; pending
 * serialization flushes through the lease on unmount and switch.
 */
import { memo, useEffect, useRef } from "react";
import {
  DocumentAuthority,
  getViewEndpoints,
  getViewServices,
  type ViewProps,
} from "@workspace/views/contracts";
import { createBoardPrefs } from "../lib/boardPrefs";
import {
  KanbanDocumentController,
  type KanbanEndpointQueries,
} from "../hooks/kanbanDocumentLease";
import {
  mountKanbanView,
  type KanbanViewMountHandle,
} from "./native/view";

/** Remount the board surface on doc change to reset transient UI state. */
export const KanbanView = memo(function KanbanView(props: ViewProps) {
  return (
    <KanbanViewContent
      key={`${props.leafId ?? ""}:${props.tab.id}:${props.tab.path}:${props.tab.docEpoch ?? 0}`}
      {...props}
    />
  );
});

const KanbanViewContent = memo(function KanbanViewContent(
  props: ViewProps,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<KanbanViewMountHandle | null>(null);
  const initialRef = useRef({ tab: props.tab, leafId: props.leafId });

  useEffect(() => {
    const container = containerRef.current;
    const { tab, leafId } = initialRef.current;
    if (!container) return;
    const services = getViewServices();
    let endpoints = services?.endpoints;
    if (!endpoints) {
      try {
        endpoints = getViewEndpoints();
      } catch {
        endpoints = undefined;
      }
    }
    const queries = endpoints?.queries as unknown as
      | KanbanEndpointQueries
      | undefined;
    if (!queries) return;
    const authority = services?.documentAuthority ?? new DocumentAuthority();
    const ownsAuthority = !services?.documentAuthority;
    const controller = new KanbanDocumentController({
      path: tab.path,
      leafId: leafId || tab.id,
      queries,
      authority,
      subscribeExternal: services?.onFileChanged,
    });
    const prefs = createBoardPrefs();
    const handle = mountKanbanView(container, {
      controller,
      prefs,
      initialViewState: tab.viewState,
    });
    handleRef.current = handle;
    const reg = services?.viewStates?.register(tab.id, {
      getViewState: () => handle.getViewState(),
    });
    void controller.load();
    return () => {
      services?.viewStates?.harvestToPath(tab.id, tab.path);
      reg?.dispose();
      handleRef.current = null;
      handle.destroy();
      controller.destroy();
      if (ownsAuthority) authority.dispose();
    };
  }, []);

  useEffect(() => {
    handleRef.current?.updateViewState(props.tab.viewState);
  }, [props.tab.viewState]);

  return <div ref={containerRef} className="h-full w-full" />;
});
