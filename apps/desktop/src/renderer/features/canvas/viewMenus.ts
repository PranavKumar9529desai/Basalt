import type {
  CanvasChromeHost,
  CanvasContextTarget,
  CanvasMenuHandle,
} from "./chrome/chromeHost";
import type { Point } from "./engine/geometry";
import { FILE_SIZE, TEXT_SIZE } from "./lib/nodeKinds";
import type { Side } from "./types";
import type { CanvasActions } from "./viewActions";
import type { CanvasTransfer } from "./viewTransfer";
import type { CanvasPickers } from "./viewPickers";

export interface CanvasMenuDeps {
  readonly wrapperEl: HTMLElement;
  readonly chrome: () => CanvasChromeHost;
  readonly actions: () => CanvasActions;
  readonly pickers: CanvasPickers;
  readonly transfer: () => CanvasTransfer | null;
  readonly isReadOnly: () => boolean;
  readonly openNote: (at?: Point) => void;
  /** Settle (clear) the uncommitted connect ghost after the menu commits/dismisses. */
  readonly onSettleConnect?: () => void;
}

export interface CanvasMenus {
  showEdgeDrop(
    clientAnchor: Point,
    flowPos: Point,
    sourceNodeId: string,
    sourceSide: Side,
  ): boolean;
  showContext(target: CanvasContextTarget, anchor: Point): void;
  dismiss(): void;
}

export function createCanvasMenus(deps: CanvasMenuDeps): CanvasMenus {
  const { wrapperEl, pickers, openNote } = deps;
  let edgeMenu: CanvasMenuHandle | null = null;
  let edgeSeq = 0;
  let contextMenu: CanvasMenuHandle | null = null;

  const dismissEdge = (): void => {
    edgeMenu?.dismiss();
    edgeMenu = null;
  };

  const centeredAt = (flowPos: Point, size: { width: number; height: number }) => ({
    x: Math.round(flowPos.x - size.width / 2),
    y: Math.round(flowPos.y - size.height / 2),
  });

  return {
    showEdgeDrop(clientAnchor, flowPos, sourceNodeId, sourceSide) {
      if (deps.isReadOnly()) return false;
      const token = ++edgeSeq;
      const previousMenu = edgeMenu;
      edgeMenu = null;
      previousMenu?.dismiss();

      const rect = wrapperEl.getBoundingClientRect();
      const drop = { flowPos, connection: { sourceNodeId, sourceSide } };
      const settle = (): void => {
        if (token === edgeSeq) deps.onSettleConnect?.();
      };
      edgeMenu = deps.chrome().showEdgeDropMenu(
        { x: clientAnchor.x - rect.left, y: clientAnchor.y - rect.top },
        {
          onAddCard: () => {
            if (token !== edgeSeq) return;
            deps
              .actions()
              .addConnectedText(
                centeredAt(drop.flowPos, TEXT_SIZE),
                drop.connection,
              );
            settle();
          },
          onAddNote: () => {
            if (token !== edgeSeq) return;
            pickers.openNote({
              at: centeredAt(drop.flowPos, FILE_SIZE.file),
              connection: drop.connection,
            });
            settle();
          },
          onAddMedia: () => {
            if (token !== edgeSeq) return;
            pickers.openAsset({
              at: centeredAt(drop.flowPos, FILE_SIZE.file),
              connection: drop.connection,
            });
            settle();
          },
          onDismiss: () => {
            if (token !== edgeSeq) return;
            edgeMenu = null;
            settle();
          },
        },
      );
      return true;
    },
    showContext(target, anchor) {
      contextMenu?.dismiss();
      const actions = deps.actions();
      contextMenu = deps.chrome().showContextMenu(target, anchor, {
        onAddCard: (wx, wy) => actions.addTextCard({ x: wx, y: wy }),
        onAddNote: (at) => openNote(at),
        onAddMedia: (at) => actions.addMedia(at),
        onAddLink: (wx, wy) => actions.addLink({ x: wx, y: wy }),
        onAddGroup: (wx, wy) => actions.addGroup({ x: wx, y: wy }),
        onPaste: () => {
          void deps.transfer()?.paste();
        },
        onEditNode: (nodeId) => actions.editNode(nodeId),
        onConvertToFile: (nodeId) => actions.convertToFile(nodeId),
        onGroupSelection: () => actions.groupSelection(),
        onDeleteSelection: () => actions.deleteSelection(),
        onEditEdgeLabel: (edgeId) => actions.editEdgeLabel(edgeId),
        onFollowConnection: (edgeId) => actions.followConnection(edgeId),
        onDeleteEdge: (edgeId) => actions.deleteEdge(edgeId),
        onDismiss: () => {
          contextMenu = null;
        },
      });
    },
    dismiss() {
      edgeSeq += 1;
      dismissEdge();
      deps.onSettleConnect?.();
      contextMenu?.dismiss();
      contextMenu = null;
    },
  };
}
