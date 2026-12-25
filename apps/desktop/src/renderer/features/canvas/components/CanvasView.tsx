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
import { getViewServices, type ViewProps } from "@workspace/views";
import { DocumentConflictBanner } from "@workspace/views/react";

import { CanvasToolbar } from "./CanvasToolbar";
import { CanvasContextMenu, type ContextTarget } from "./CanvasContextMenu";
import { NotePickerModal } from "./NotePickerModal";
import { AssetPickerModal } from "./AssetPickerModal";

import { CanvasEdge } from "../edges/CanvasEdge";
import { GuidelineLines } from "./GuidelineLines";
import { CanvasContext } from "../lib/CanvasContext";
import { assembleNodeTypes } from "../lib/nodeKinds";
import { setActiveCanvas } from "../lib/commands";
import { useCanvasScene } from "../hooks/useCanvasScene";
import { useCanvasKeyboard } from "../hooks/useCanvasKeyboard";
import { useCanvasModals } from "../hooks/useCanvasModals";
import { withCanvasRoutingObstacles } from "../lib/bezier";

const edgeTypes = {
  bezier: CanvasEdge,
};

const nodeTypes = assembleNodeTypes();

function CanvasFlow({ tab, leafId }: ViewProps) {
  const reactFlowInstance = useReactFlow();
  const scene = useCanvasScene({ tab, leafId, reactFlowInstance });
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
    setActiveCanvas({
      groupSelection: scene.groupSelection,
      deleteSelection: scene.deleteSelection,
      selectionCount: scene.selectionCount,
      scene,
      openNotePicker: () => setIsNotePickerOpen(true),
      openAssetPicker: () => setIsAssetPickerOpen(true),
    });
    return () => setActiveCanvas(null);
  }, [scene, setIsNotePickerOpen, setIsAssetPickerOpen]);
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
  useEffect(() => {
    const viewStates = getViewServices()?.viewStates;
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
  }, [tab.id, tab.docEpoch]);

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

  // Memoized or every card re-renders on any scene change (context updates
  // bypass React.memo): `scene` is rebuilt each render by design.
  const contextValue = useMemo(
    () => ({
      updateNodeData: scene.updateNodeData,
      saveNow: scene.saveNow,
      path: tab.path,
    }),
    [scene.updateNodeData, scene.saveNow, tab.path],
  );

  return (
    <CanvasContext.Provider value={contextValue}>
      <div className="flex h-full w-full flex-col bg-[var(--sat-surface-0)]">
        {scene.hasConflict && (
          <DocumentConflictBanner
            onKeepMine={scene.resolveConflictKeepMine}
            onReload={scene.resolveConflictReload}
          />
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
          <NotePickerModal
            isOpen={isNotePickerOpen}
            onClose={() => setIsNotePickerOpen(false)}
            onSelect={handleSelectNote}
          />
          <AssetPickerModal
            isOpen={isAssetPickerOpen}
            onClose={() => setIsAssetPickerOpen(false)}
            onSelect={handleSelectAsset}
          />
        </div>
        </div>
      </div>
    </CanvasContext.Provider>
  );
}

export function CanvasView({ tab, leafId }: ViewProps) {
  return (
    <ReactFlowProvider>
      <CanvasFlow tab={tab} leafId={leafId} />
    </ReactFlowProvider>
  );
}
