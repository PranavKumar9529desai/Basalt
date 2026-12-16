import { act, render } from "@testing-library/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
    hostCall.mockImplementation(async (endpoint) =>
      endpoint === "open_canvas_with_rev" ? { content: payload, rev: "r1" } : payload,
    );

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
    hostCall.mockImplementation(async (endpoint) =>
      endpoint === "open_canvas_with_rev" ? { content: payload, rev: "r1" } : payload,
    );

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

  it("closes the load gate when tab.path switches, until the new load lands", async () => {
    const payloadA = JSON.stringify({
      nodes: [{ id: "a1", type: "text", text: "A", x: 0, y: 0, width: 100, height: 80 }],
      edges: [],
    });
    const payloadB = JSON.stringify({
      nodes: [
        { id: "b1", type: "text", text: "B1", x: 0, y: 0, width: 100, height: 80 },
        { id: "b2", type: "text", text: "B2", x: 300, y: 0, width: 100, height: 80 },
      ],
      edges: [],
    });
    let resolveB: (value: unknown) => void = () => {};
    const pendingB = new Promise<unknown>((resolve) => {
      resolveB = resolve;
    });
    hostCall.mockResolvedValueOnce({ content: payloadA, rev: "rA" });
    hostCall.mockImplementationOnce(() => pendingB);

    const fitView = vi.fn();
    const markLoaded = vi.fn();
    const loadedRef = { current: false };
    const tabA = {
      id: "tA",
      path: "a-race.canvas",
      title: "a-race.canvas",
      viewType: "canvas",
    } as unknown as ViewTabInfo;
    const tabB = {
      id: "tB",
      path: "b-race.canvas",
      title: "b-race.canvas",
      viewType: "canvas",
    } as unknown as ViewTabInfo;

    const probe = { gateAfterSwitch: true, committedCount: 0 };
    const instance = { fitView } as unknown as ReactFlowInstance;

    function Harness({ tab }: { tab: ViewTabInfo }) {
      const [nodes, setNodes] = useState<CanvasXYNode[]>([]);
      const nodesRef = useRef<CanvasXYNode[]>([]);
      const edgesRef = useRef<Edge[]>([]);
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

      // Capture in a layout effect, ahead of passive effects (including useCanvasLoader's load effect).
      useLayoutEffect(() => {
        probe.gateAfterSwitch = loadedRef.current;
      }, [tab.path]);

      useEffect(() => {
        probe.committedCount = nodes.length;
      }, [tab.path, nodes]);

      return null;
    }

    const view = render(<Harness tab={tabA} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(loadedRef.current).toBe(true);
    expect(probe.committedCount).toBe(1);

    await act(async () => {
      view.rerender(<Harness tab={tabB} />);
    });
    // load effect for tabB is pending (its read has not resolved).
    expect(probe.gateAfterSwitch).toBe(false);
    expect(loadedRef.current).toBe(false);

    await act(async () => {
      resolveB({ content: payloadB, rev: "rB" });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(loadedRef.current).toBe(true);
    expect(probe.committedCount).toBe(2);
    expect(markLoaded.mock.calls.map((call) => call[0])).toEqual([
      "a-race.canvas",
      "b-race.canvas",
    ]);
    // The parsed document rides along as the revision-check baseline.
    expect(markLoaded.mock.calls[0][1]).toMatchObject({ nodes: [{ id: "a1" }] });
    expect(markLoaded.mock.calls[1][1]).toMatchObject({
      nodes: [{ id: "b1" }, { id: "b2" }],
    });
  });

  it("reloadRef re-reads the current path and replaces the scene", async () => {
    const payloadV1 = JSON.stringify({
      nodes: [{ id: "v1", type: "text", text: "one", x: 0, y: 0, width: 100, height: 80 }],
      edges: [],
    });
    const payloadV2 = JSON.stringify({
      nodes: [
        { id: "v2a", type: "text", text: "two", x: 0, y: 0, width: 100, height: 80 },
        { id: "v2b", type: "text", text: "three", x: 300, y: 0, width: 100, height: 80 },
      ],
      edges: [],
    });
    hostCall.mockResolvedValueOnce({ content: payloadV1, rev: "r1" });
    hostCall.mockResolvedValueOnce({ content: payloadV2, rev: "r2" });

    const fitView = vi.fn();
    const markLoaded = vi.fn();
    const reloadRef = { current: null as (() => Promise<void>) | null };
    const probe = { ids: [] as string[] };
    const tab = {
      id: "t-reload",
      path: "reload.canvas",
      title: "reload.canvas",
      viewType: "canvas",
    } as unknown as ViewTabInfo;

    function Harness() {
      const [nodes, setNodes] = useState<CanvasXYNode[]>([]);
      const nodesRef = useRef<CanvasXYNode[]>([]);
      const edgesRef = useRef<Edge[]>([]);
      const loadedRef = useRef(false);
      const [, setEdges] = useState<Edge[]>([]);

      useCanvasLoader({
        tab,
        reactFlowInstance: { fitView } as unknown as ReactFlowInstance,
        nodes,
        nodesRef,
        edgesRef,
        setNodes,
        setEdges,
        loadedRef,
        markLoaded,
        reloadRef,
      });

      useEffect(() => {
        probe.ids = nodes.map((n) => n.id);
      }, [nodes]);

      return null;
    }

    render(<Harness />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(probe.ids).toEqual(["v1"]);

    await act(async () => {
      await reloadRef.current?.();
    });
    expect(probe.ids).toEqual(["v2a", "v2b"]);
    expect(hostCall).toHaveBeenCalledTimes(2);
    expect(markLoaded.mock.calls.map((call) => call[0])).toEqual([
      "reload.canvas",
      "reload.canvas",
    ]);
    expect(markLoaded.mock.calls[1][1]).toMatchObject({
      nodes: [{ id: "v2a" }, { id: "v2b" }],
    });
  });
});
