import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  useReactFlow,
  ConnectionMode,
  ConnectionLineType,
  SelectionMode,
  MarkerType,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { ViewTabInfo } from "@workspace/app-api";

import { CanvasToolbar } from "./CanvasToolbar";
import { CanvasContextMenu, type ContextTarget } from "./CanvasContextMenu";
import { NotePickerModal } from "./NotePickerModal";
import { AssetPickerModal } from "./AssetPickerModal";

import { CanvasEdge } from "../edges/CanvasEdge";
import { GuidelineLines } from "./GuidelineLines";
import { CanvasContext } from "../lib/CanvasContext";
import {
  CanvasConflictBanner,
  CanvasOverlayPortal,
  type CanvasViewContextValue,
} from "../lib/canvasViewContext";
import { assembleNodeTypes } from "../lib/nodeKinds";
import {
  clearActiveCanvas,
  setActiveCanvas,
  type CanvasCommandHandle,
} from "../lib/commands";
import { useCanvasScene } from "../hooks/useCanvasScene";
import { useCanvasKeyboard } from "../hooks/useCanvasKeyboard";
import { useCanvasModals } from "../hooks/useCanvasModals";
import { withCanvasRoutingObstacles } from "../lib/bezier";

const edgeTypes = Object.freeze({
  bezier: CanvasEdge,
});

export interface CanvasViewProps {
  readonly tab: ViewTabInfo;
  readonly leafId: string;
  readonly app?: unknown;
  readonly viewContext?: CanvasViewContextValue;
  readonly overlayHostEl?: HTMLElement | null;
  readonly isVisible?: boolean;
  readonly onOverlayStateChange?: (
    overlayId: string,
    open: boolean,
    onEscape?: () => void,
  ) => void;
}

function CanvasFlow({
  tab,
  leafId,
  viewContext,
  overlayHostEl,
  isVisible = true,
  onOverlayStateChange,
}: CanvasViewProps) {
  const reactFlowInstance = useReactFlow();
  const scene = useCanvasScene({
    tab,
    leafId,
    reactFlowInstance,
    viewContext,
  });
  const nodeTypes = useMemo(() => assembleNodeTypes(), []);
  useCanvasKeyboard({ scene, containerRef: scene.containerRef });
  const routedEdges = useMemo(
    () => withCanvasRoutingObstacles(scene.nodes, scene.edges),
    [scene.nodes, scene.edges],
  );
  const [ctxMenu, setCtxMenu] = useState<{
    target: ContextTarget;
    anchor: { x: number; y: number };
  } | null>(null);
  const {
    isNotePickerOpen,
    setIsNotePickerOpen,
    isAssetPickerOpen,
    setIsAssetPickerOpen,
    handleSelectNote,
    handleSelectAsset,
  } = useCanvasModals({ scene });

  useEffect(() => {
    if (!isVisible) return;
    const handle: CanvasCommandHandle = {
      groupSelection: scene.groupSelection,
      deleteSelection: scene.deleteSelection,
      selectionCount: scene.selectionCount,
      scene,
      openNotePicker: () => setIsNotePickerOpen(true),
      openAssetPicker: () => setIsAssetPickerOpen(true),
    };
    setActiveCanvas(handle);
    return () => clearActiveCanvas(handle);
  }, [isVisible, scene, setIsNotePickerOpen, setIsAssetPickerOpen]);

  useEffect(() => {
    onOverlayStateChange?.("note-picker", isNotePickerOpen && isVisible, () =>
      setIsNotePickerOpen(false),
    );
  }, [isNotePickerOpen, isVisible, onOverlayStateChange, setIsNotePickerOpen]);

  useEffect(() => {
    onOverlayStateChange?.("asset-picker", isAssetPickerOpen && isVisible, () =>
      setIsAssetPickerOpen(false),
    );
  }, [isAssetPickerOpen, isVisible, onOverlayStateChange, setIsAssetPickerOpen]);

  useEffect(() => {
    onOverlayStateChange?.("context-menu", Boolean(ctxMenu) && isVisible, () =>
      setCtxMenu(null),
    );
  }, [ctxMenu, isVisible, onOverlayStateChange]);

  useEffect(() => {
    onOverlayStateChange?.(
      "conflict-banner",
      scene.hasConflict && isVisible,
    );
  }, [scene.hasConflict, isVisible, onOverlayStateChange]);

  useEffect(() => {
    return () => {
      onOverlayStateChange?.("note-picker", false);
      onOverlayStateChange?.("asset-picker", false);
      onOverlayStateChange?.("context-menu", false);
      onOverlayStateChange?.("conflict-banner", false);
    };
  }, [onOverlayStateChange]);

  const reactFlowRef = useRef(reactFlowInstance);
  reactFlowRef.current = reactFlowInstance;
  const docRef = useRef({
    path: tab.path,
    docEpoch: tab.docEpoch,
    prevPath: tab.path,
  });
  if (docRef.current.docEpoch !== tab.docEpoch) {
    docRef.current = {
      prevPath: docRef.current.path,
      path: tab.path,
      docEpoch: tab.docEpoch,
    };
  } else if (docRef.current.path !== tab.path) {
    docRef.current = { ...docRef.current, path: tab.path };
  }
  const injectedViewStates = viewContext?.viewStates;
  useEffect(() => {
    const viewStates = injectedViewStates;
    const providerEpoch = docRef.current.docEpoch;
    const reg = viewStates?.register(tab.id, {
      getViewState: () => {
        const vp = reactFlowRef.current.getViewport();
        return {
          type: "canvas",
          pan: { x: vp.x, y: vp.y },
          zoom: vp.zoom,
        };
      },
    });
    return () => {
      const current = docRef.current;
      const targetPath =
        current.docEpoch !== providerEpoch ? current.prevPath : current.path;
      viewStates?.harvestToPath(tab.id, targetPath);
      reg?.dispose();
    };
  }, [injectedViewStates, tab.id, tab.docEpoch]);

  const defaultViewport = useMemo(() => {
    const vs = tab.viewState;
    if (
      vs &&
      typeof vs === "object" &&
      "type" in vs &&
      vs.type === "canvas" &&
      "pan" in vs &&
      vs.pan &&
      typeof vs.pan === "object" &&
      "x" in vs.pan &&
      typeof vs.pan.x === "number" &&
      "y" in vs.pan &&
      typeof vs.pan.y === "number" &&
      "zoom" in vs &&
      typeof vs.zoom === "number"
    ) {
      return { x: vs.pan.x, y: vs.pan.y, zoom: vs.zoom };
    }
    return undefined;
  }, [tab.viewState]);

  useEffect(() => {
    if (defaultViewport) {
      reactFlowInstance.setViewport(defaultViewport);
    }
  }, [reactFlowInstance, defaultViewport]);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const pos = reactFlowInstance.screenToFlowPosition({
        x: e.clientX,
        y: e.clientY,
      });
      setCtxMenu({
        target: { kind: "background", wx: pos.x, wy: pos.y },
        anchor: { x: e.clientX, y: e.clientY },
      });
    },
    [reactFlowInstance],
  );

  // Memoized so card subtrees skip re-rendering on scene object rebuilds.
  const contextValue = useMemo(
    () => ({
      updateNodeData: scene.updateNodeData,
      saveNow: scene.saveNow,
      path: tab.path,
      viewContext: viewContext ?? null,
    }),
    [scene.updateNodeData, scene.saveNow, tab.path, viewContext],
  );

  return (
    <CanvasContext.Provider value={contextValue}>
      <div className="flex h-full w-full flex-col bg-[var(--sat-surface-0)]">
        {scene.hasConflict && (
          <CanvasOverlayPortal
            overlayHostEl={overlayHostEl}
            leafId={leafId}
            layer="banner"
            isVisible={isVisible}
          >
            <CanvasConflictBanner
              onKeepMine={scene.resolveConflictKeepMine}
              onReload={scene.resolveConflictReload}
            />
          </CanvasOverlayPortal>
        )}
        {/* Node shells stay mounted so their placeholders preserve geometry and handles. */}
        <div
          ref={scene.containerRef}
          tabIndex={-1}
          className="relative min-h-0 w-full flex-1 outline-hidden"
          onContextMenu={handleContextMenu}
          onDoubleClick={scene.creators.handleDoubleClick}
        >
          <ReactFlow
            nodes={scene.nodes}
            edges={routedEdges}
            onNodesChange={scene.onNodesChange}
            onEdgesChange={scene.onEdgesChange}
            onConnect={scene.connect.onConnect}
            onConnectStart={scene.connect.onConnectStart}
            onConnectEnd={scene.connect.onConnectEnd}
            onNodeDragStart={scene.creators.onNodeDragStart}
            onNodeDragStop={scene.creators.onNodeDragStop}
            onPaneClick={scene.clearGhost}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onlyRenderVisibleElements={false}
            connectionMode={ConnectionMode.Loose}
            connectionLineType={ConnectionLineType.Bezier}
            connectionLineStyle={{
              stroke: "var(--sat-accent-fill)",
              strokeWidth: 2,
            }}
            defaultEdgeOptions={{
              type: "bezier",
              markerEnd: {
                type: MarkerType.ArrowClosed,
                color: "var(--sat-accent-primary)",
              },
              style: {
                stroke: "var(--sat-accent-fill)",
                strokeWidth: 2,
              },
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }}
            onDrop={scene.creators.onDrop}
            selectionMode={SelectionMode.Partial}
            selectionOnDrag={true}
            panOnDrag={[1, 2]}
            panActivationKeyCode="Space"
            snapToGrid={true}
            snapGrid={[12, 12]}
            deleteKeyCode={["Backspace", "Delete"]}
            defaultViewport={defaultViewport}
            fitView={!defaultViewport && tab.line === undefined}
            minZoom={0.1}
            maxZoom={4}
          >
            <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} />
            <GuidelineLines
              verticalLine={scene.guidelines.vertical}
              horizontalLine={scene.guidelines.horizontal}
              verticalLines={scene.guidelines.verticalLines}
              horizontalLines={scene.guidelines.horizontalLines}
            />
          </ReactFlow>

          <div className="pointer-events-auto">
            <CanvasToolbar
              onAddTextCard={() => scene.creators.handleAddTextCard()}
              onAddNote={() => setIsNotePickerOpen(true)}
              onAddMedia={() => setIsAssetPickerOpen(true)}
              onAddLink={() => scene.creators.handleAddLink()}
              onAddGroup={() => scene.creators.handleAddGroup()}
              onZoomToFit={() =>
                reactFlowInstance.fitView({ padding: 0.2, duration: 200 })
              }
            />
          </div>
        </div>

        <CanvasOverlayPortal
          overlayHostEl={overlayHostEl}
          leafId={leafId}
          layer="menu"
          isVisible={isVisible && Boolean(ctxMenu)}
        >
          <CanvasContextMenu
            target={ctxMenu?.target ?? null}
            anchor={ctxMenu?.anchor ?? null}
            onClose={() => setCtxMenu(null)}
            onAddTextCard={scene.creators.handleAddTextCard}
            onAddNote={() => setIsNotePickerOpen(true)}
            onDeleteSelection={scene.deleteSelection}
            onGroupSelection={scene.groupSelection}
            onPaste={() => void scene.clipboard.paste()}
          />
        </CanvasOverlayPortal>

        <CanvasOverlayPortal
          overlayHostEl={overlayHostEl}
          leafId={leafId}
          layer="modal"
          isVisible={isVisible && (isNotePickerOpen || isAssetPickerOpen)}
        >
          <NotePickerModal
            isOpen={isNotePickerOpen}
            onClose={() => setIsNotePickerOpen(false)}
            onSelect={handleSelectNote}
            searchNotes={viewContext?.searchNotes}
          />
          <AssetPickerModal
            isOpen={isAssetPickerOpen}
            onClose={() => setIsAssetPickerOpen(false)}
            onSelect={handleSelectAsset}
            listAssets={viewContext?.listAssets}
          />
        </CanvasOverlayPortal>
      </div>
    </CanvasContext.Provider>
  );
}

export function CanvasView({
  tab,
  leafId,
  viewContext,
  overlayHostEl,
  isVisible = true,
  onOverlayStateChange,
}: CanvasViewProps) {
  return (
    <ReactFlowProvider>
      <CanvasFlow
        tab={tab}
        leafId={leafId}
        viewContext={viewContext}
        overlayHostEl={overlayHostEl}
        isVisible={isVisible}
        onOverlayStateChange={onOverlayStateChange}
      />
    </ReactFlowProvider>
  );
}
