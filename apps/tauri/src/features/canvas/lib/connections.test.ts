import { describe, expect, it, vi } from "vitest";
import type { RefObject } from "react";
import { createGhostHandlers } from "./connections";
import type { SceneCore } from "./scene";

/** Fake scene closed over recorded verb calls — the ghost lifecycle must
 *  drive verbs (addTransient/commitGhost/clearGhost/addEdges), never raw
 *  setState. */
function fakeScene() {
  const calls = {
    addTransient: [] as Parameters<SceneCore["addTransient"]>[],
    commitGhost: [] as Parameters<SceneCore["commitGhost"]>[0][],
    clearGhost: 0,
    addEdges: [] as Parameters<SceneCore["addEdges"]>[0][],
  };
  const scene = {
    reactFlowInstance: {
      screenToFlowPosition: (p: { x: number; y: number }) => p,
    },
    addNode: vi.fn(),
    addNodes: vi.fn(),
    addEdges: (edges: Parameters<SceneCore["addEdges"]>[0]) => {
      calls.addEdges.push(edges);
    },
    removeNodes: vi.fn(),
    addTransient: (
      nodes: Parameters<SceneCore["addTransient"]>[0],
      edges?: Parameters<SceneCore["addTransient"]>[1],
    ) => {
      calls.addTransient.push([nodes, edges]);
    },
    commitGhost: (replacement: Parameters<SceneCore["commitGhost"]>[0]) => {
      calls.commitGhost.push(replacement);
    },
    clearGhost: () => {
      calls.clearGhost += 1;
    },
    updateNodeData: vi.fn(),
    deleteSelection: vi.fn(),
    groupSelection: vi.fn(),
    saveNow: vi.fn(),
  } as unknown as SceneCore;
  return { scene, calls };
}

const ref = (
  value: { nodeId: string; handleId: string | null } | null,
): RefObject<{ nodeId: string; handleId: string | null } | null> => ({
  current: value,
});

type Handler = ReturnType<typeof createGhostHandlers>;
type ConnectEndEvent = Parameters<Handler["onConnectEnd"]>[0];

/** FinalConnectionState is never read by createGhostHandlers (gesture state
 *  lives in connectingNodeRef + the event target), so a minimal cast is all
 *  the fixture needs. */
const connState = { isValid: true } as unknown as Parameters<
  Handler["onConnectEnd"]
>[1];

/** Drag ends over empty pane space — the gesture that spawns the ghost. */
function paneEnd(x: number, y: number): ConnectEndEvent {
  return {
    target: {
      classList: { contains: (c: string) => c === "react-flow__pane" },
    },
    clientX: x,
    clientY: y,
  } as unknown as ConnectEndEvent;
}

function nodeEnd(): ConnectEndEvent {
  return {
    target: { classList: { contains: () => false } },
  } as unknown as ConnectEndEvent;
}

describe("canvas connect/ghost gesture", () => {
  it("onConnectEnd over the pane inserts a transient ghost card + edge", () => {
    const { scene, calls } = fakeScene();
    const handlers = createGhostHandlers({
      scene,
      connectingNodeRef: ref({ nodeId: "src-1", handleId: "right" }),
    });

    handlers.onConnectEnd(paneEnd(700, 500), connState);

    expect(calls.addTransient).toHaveLength(1);
    const [nodes, edges] = calls.addTransient[0];
    expect(nodes).toHaveLength(1);
    expect(nodes[0].type).toBe("canvasGhost");
    expect(nodes[0].id.startsWith("ghost-")).toBe(true);
    expect(edges?.[0].source).toBe("src-1");
    expect(edges?.[0].target).toBe(nodes[0].id);
    // Transient state must NOT be committed to the document yet.
    expect(calls.commitGhost).toHaveLength(0);
    expect(calls.addEdges).toHaveLength(0);
  });

  it("does not spawn a ghost when the drag ends on a node handle", () => {
    const { scene, calls } = fakeScene();
    const handlers = createGhostHandlers({
      scene,
      connectingNodeRef: ref({ nodeId: "src-1", handleId: "right" }),
    });

    handlers.onConnectEnd(nodeEnd(), connState);

    expect(calls.addTransient).toHaveLength(0);
  });

  it("the ghost card's commit button swaps it for a real text card + edge", () => {
    const { scene, calls } = fakeScene();
    const handlers = createGhostHandlers({
      scene,
      connectingNodeRef: ref({ nodeId: "src-1", handleId: "right" }),
    });

    handlers.onConnectEnd(paneEnd(700, 500), connState);
    const ghost = calls.addTransient[0][0][0];
    const onCommit = (ghost.data as { onCommit?: () => void }).onCommit;
    expect(onCommit).toBeTypeOf("function");
    onCommit!();

    expect(calls.commitGhost).toHaveLength(1);
    const { nodes, edges } = calls.commitGhost[0];
    expect(nodes).toHaveLength(1);
    expect(nodes[0].type).toBe("canvasText");
    expect(edges).toHaveLength(1);
    // The real edge chains the ghost's source back to the committed card.
    expect(edges[0].source).toBe("src-1");
    expect(edges[0].target).toBe(nodes[0].id);
    expect(edges[0].sourceHandle).toBe("right");
  });

  it("the ghost card's dismiss button clears the ghost without saving", () => {
    const { scene, calls } = fakeScene();
    const handlers = createGhostHandlers({
      scene,
      connectingNodeRef: ref({ nodeId: "src-1", handleId: null }),
    });

    handlers.onConnectEnd(paneEnd(700, 500), connState);
    const ghost = calls.addTransient[0][0][0];
    const onDismiss = (ghost.data as { onDismiss?: () => void }).onDismiss;
    onDismiss!();

    expect(calls.clearGhost).toBe(1);
    expect(calls.commitGhost).toHaveLength(0);
  });

  it("onConnect dismisses any ghost and appends the real edge", () => {
    const { scene, calls } = fakeScene();
    const handlers = createGhostHandlers({
      scene,
      connectingNodeRef: ref({ nodeId: "src-1", handleId: null }),
    });

    handlers.onConnect({
      source: "src-1",
      sourceHandle: null,
      target: "dst-1",
      targetHandle: null,
    });

    expect(calls.clearGhost).toBe(1);
    expect(calls.addEdges).toHaveLength(1);
    expect(calls.addEdges[0][0].source).toBe("src-1");
    expect(calls.addEdges[0][0].target).toBe("dst-1");
  });
});
