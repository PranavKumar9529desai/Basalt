import { act, render } from "@testing-library/react";
import { useEffect, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Edge, ReactFlowInstance } from "@xyflow/react";
import type { ViewTabInfo } from "@workspace/views";
import type { CanvasXYNode } from "../lib/mapper";
import { waitForCanvasReady } from "../lib/benchHook";
import { useCanvasLoader } from "./useCanvasLoader";
const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

describe("useCanvasLoader", () => {
  beforeEach(() => {
    hostCall.mockReset();
    vi.stubGlobal(
      "requestAnimationFrame",
      (cb: FrameRequestCallback) =>
        setTimeout(() => cb(0), 0) as unknown as number,
    );
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads once across reactFlowInstance updates and signals ready after commit", async () => {
    const payload = JSON.stringify({
      nodes: [
        {
          id: "n0",
          type: "text",
          x: 0,
          y: 0,
          width: 250,
          height: 140,
          text: "A",
        },
        {
          id: "n1",
          type: "text",
          x: 300,
          y: 0,
          width: 250,
          height: 140,
          text: "B",
        },
      ],
      edges: [],
    });
    hostCall.mockResolvedValue(payload);

    let committedCount = 0;
    const fitView = vi.fn();
    const markLoaded = vi.fn();
    const tab = {
      id: "t1",
      path: "bench.canvas",
      title: "bench.canvas",
      viewType: "canvas",
    } as unknown as ViewTabInfo;

    function Harness({ instance }: { instance: ReactFlowInstance }) {
      const [nodes, setNodes] = useState<CanvasXYNode[]>([]);
      const nodesRef = useRef<CanvasXYNode[]>([]);
      const edgesRef = useRef<Edge[]>([]);
      const loadedRef = useRef(false);
      const [, setEdges] = useState<Edge[]>([]);

      useCanvasLoader({
        tab,
        reactFlowInstance: instance,
        nodes,
        nodesRef,
        edgesRef,
        setNodes,
        setEdges,
        loadedRef,
        markLoaded,
      });

      useEffect(() => {
        committedCount = nodes.length;
      }, [nodes]);

      return null;
    }

    const readyPromise = waitForCanvasReady("bench.canvas", 2, 1000).then(
      () => committedCount,
    );

    const firstInstance = { fitView } as unknown as ReactFlowInstance;
    const secondInstance = { fitView } as unknown as ReactFlowInstance;
    const view = render(<Harness instance={firstInstance} />);
    await act(async () => {
      view.rerender(<Harness instance={secondInstance} />);
      await new Promise((r) => setTimeout(r, 20));
    });

    await expect(readyPromise).resolves.toBe(2);
    expect(hostCall).toHaveBeenCalledTimes(1);
    expect(fitView).toHaveBeenCalledOnce();
  });

  it("skips fitView on load when tab.viewState is already set", async () => {
    const payload = JSON.stringify({
      nodes: [{ id: "n1", type: "text", text: "one", x: 0, y: 0, width: 100, height: 80 }],
      edges: [],
    });
    hostCall.mockResolvedValue(payload);

    const fitView = vi.fn();
    const markLoaded = vi.fn();
    const tab = {
      id: "t2",
      path: "saved.canvas",
      title: "saved.canvas",
      viewType: "canvas",
      viewState: { type: "canvas", pan: { x: 120, y: -40 }, zoom: 1.5 },
    } as unknown as ViewTabInfo;

    function Harness({ instance }: { instance: ReactFlowInstance }) {
      const [nodes, setNodes] = useState<CanvasXYNode[]>([]);
      const nodesRef = useRef<CanvasXYNode[]>([]);
      const edgesRef = useRef<Edge[]>([]);
      const loadedRef = useRef(false);
      const [, setEdges] = useState<Edge[]>([]);

      useCanvasLoader({
        tab,
        reactFlowInstance: instance,
        nodes,
        nodesRef,
        edgesRef,
        setNodes,
        setEdges,
        loadedRef,
        markLoaded,
      });

      return null;
    }

    const readyPromise = waitForCanvasReady("saved.canvas", 1, 1000);
    const instance = { fitView } as unknown as ReactFlowInstance;
    await act(async () => {
      render(<Harness instance={instance} />);
      await new Promise((r) => setTimeout(r, 20));
    });

    await expect(readyPromise).resolves.toBeUndefined();
    expect(fitView).not.toHaveBeenCalled();
  });
});
