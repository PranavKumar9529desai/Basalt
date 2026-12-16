import { RunOnceScheduler } from "@workspace/utils";
import {
  getViewEndpoints,
} from "@workspace/views";
import {
  decodeBinaryGraphSnapshot,
  snapshotToGraphData,
} from "../../lib/graphData";
import { emitGraphError, emitGraphFrame } from "../../lib/benchState";
import type { EngineContext } from "./context";
import {
  createGraphSnapshotLoader,
  type GraphSnapshotFailure,
} from "./snapshotLoader";
import { stopTimelapse } from "./timelapse";
import { snapshotBytesEqual } from "../../lib/snapshotFreshness";
import {
  chooseEngine,
  measuredStepOverBudget,
  probeGpuStepMs,
  readEngineOverride,
} from "../../lib/engineChoice";
export interface Loader {
  destroy: () => void;
}

/** Bounded worker recreations after a trap before surfacing the error. */
const MAX_WORKER_RECREATIONS = 2;

/**
 * Fetch the initial snapshot, choose the stable engine for its size, and
 * subscribe to vault changes. The worker stays a dynamic
 * `new Worker(new URL(...))` import, so main-thread code has no static
 * bundle of it.
 */
export function initLoader(ctx: EngineContext): Loader {
  // Freshness short-circuit state (ADR-0140 decision 50): the last committed
  // snapshot bytes. Nulled whenever held data is cleared, so a reload after a
  // clear can never skip against bytes that are no longer on screen.
  let lastSnapshot: Uint8Array | null = null;
  let pendingRefresh = false;
  let workerRecreations = 0;
  const isVisible = (): boolean => ctx.visibleRef?.current !== false;

  const handleWorkerError = (message: string): void => {
    // A trapped worker is recreated and the subset rebuilt into it
    // (ADR-0140 §33) — bounded, so a deterministically crashing graph still
    // surfaces its error instead of looping.
    if (
      workerRecreations < MAX_WORKER_RECREATIONS &&
      ctx.pathsRef.current.length > 0
    ) {
      workerRecreations += 1;
      console.warn(
        `[graphWorker] recreating worker after error (${workerRecreations}/${MAX_WORKER_RECREATIONS}): ${message}`,
      );
      ctx.workerRef.current?.terminate();
      ctx.workerRef.current = null;
      startWorker();
      ctx.rebuildRef.current();
      return;
    }
    ctx.setError(message);
    emitGraphError(message);
  };

  const startWorker = (): Worker => {
    const worker = new Worker(
      new URL("../../lib/graphWorker.ts", import.meta.url),
      {
        type: "module",
      },
    );
    ctx.workerRef.current = worker;
    worker.onerror = (err) => {
      console.error("[graphWorker error]", err);
      handleWorkerError(err.message || "Graph worker error");
    };
    worker.onmessage = (e: MessageEvent) => {
      const data = e.data;
      if ("action" in data) {
        handleWorkerError(data.message);
        return;
      }
      workerRecreations = 0;
      const prev = ctx.frameRef.current;
      // A newer sim frame supersedes the previous one — return its transferred
      // position buffer to the worker's recycled pool so ticks stop allocating
      // a fresh ArrayBuffer per frame (the pool exists but nothing fed it).
      if (prev && prev.positions && prev.positions.buffer.byteLength > 0) {
        worker.postMessage(
          { action: "recycle", buffer: prev.positions.buffer },
          [prev.positions.buffer],
        );
      }
      ctx.frameRef.current = data;
      emitGraphFrame(data);
      ctx.dirtyRef.current = true;
      if (data.alpha <= 0.002) {
        ctx.onSettledRef.current?.(data.positions);
      }
    };
    // A leaf that is already hidden must not start ticking.
    if (!isVisible()) worker.postMessage({ action: "pause" });
    return worker;
  };

  const clearGraphData = (): void => {
    lastSnapshot = null;
    ctx.syntheticRef.current = false;
    ctx.pathsRef.current = [];
    ctx.tagsRef.current = [];
    ctx.attachRef.current = [];
    ctx.isTagRef.current = [];
    ctx.isFolderRef.current = [];
    ctx.isUnresolvedRef.current = [];
    ctx.leafKindsRef.current = [];
    ctx.edgesRef.current = new Uint32Array(0);
    ctx.edgeWeightsRef.current = new Float32Array(0);
    ctx.adjRef.current = [];
    ctx.forwardAdjRef.current = [];
    ctx.backwardAdjRef.current = [];
    ctx.scaleInputsRef.current = new Float32Array(0);
    ctx.revealRef.current = new Float64Array(0);
    ctx.activeMapRef.current = [];
    ctx.activeEdgesRef.current = new Uint32Array(0);
    ctx.activeAdjRef.current = [];
  };

  const commitSnapshot = (buf: Uint8Array): void => {
    if (!buf || buf.byteLength < 24) {
      throw new Error("No graph data returned from vault");
    }
    // Freshness short-circuit (decision 50): an unchanged snapshot after a
    // vault batch skips decode, adjacency rebuild, reseed, and re-cool. The
    // held graph on screen already is this snapshot.
    if (
      lastSnapshot &&
      ctx.pathsRef.current.length > 0 &&
      snapshotBytesEqual(lastSnapshot, buf)
    ) {
      ctx.setError(null);
      ctx.setLoaded(true);
      return;
    }
    const g = decodeBinaryGraphSnapshot(buf);
    if (g.node_count === 0) {
      throw new Error("No notes are available to graph");
    }
    lastSnapshot = buf;
    // Measured engine choice (decision 30): predicted GPU step cost vs the
    // frame budget on the reference measurement; near the budget the choice
    // is confirmed by a timed probe below instead of a node-count cutoff.
    const choice = chooseEngine({
      nodeCount: g.node_count,
      edgeCount: Math.floor(g.edges.length / 2),
      gpuSupported: !!ctx.simRef.current,
      userOverride: readEngineOverride(),
    });
    if (choice.engine === "wasm" && ctx.simRef.current) {
      ctx.simRef.current.dispose();
      ctx.simRef.current = null;
      ctx.rendererRef.current?.setSimSource(null);
      console.log(
        `[Basalt Graph] ${g.node_count} nodes: WASM worker engine (${choice.reason})`,
      );
    }
    if (!ctx.simRef.current && !ctx.workerRef.current) startWorker();
    const d = snapshotToGraphData(g);
    ctx.pathsRef.current = d.paths;
    ctx.tagsRef.current = d.tags;
    ctx.attachRef.current = d.attach;
    ctx.isTagRef.current = d.isTag;
    ctx.isFolderRef.current = d.isFolder;
    ctx.isUnresolvedRef.current = d.isUnresolved;
    ctx.leafKindsRef.current = d.leafKinds;
    ctx.edgesRef.current = d.edges;
    ctx.edgeWeightsRef.current = d.edgeWeights;
    ctx.clusterRef.current = d.cluster;
    ctx.clusterCountRef.current = d.clusterCount;
    ctx.adjRef.current = d.adj;
    ctx.forwardAdjRef.current = d.forwardAdj ?? [];
    ctx.backwardAdjRef.current = d.backwardAdj ?? [];
    ctx.scaleInputsRef.current = d.scaleInputs;
    ctx.revealRef.current = d.reveal;
    ctx.setError(null);
    ctx.setLoaded(true);
    ctx.rebuildRef.current();
    // Timed probe (decision 30): one measured GPU step on this device. If it
    // busts the frame budget, fall back to the budgeted WASM worker and
    // rebuild the subset into it — the measured milliseconds, not a node
    // count, made the call.
    if (choice.engine === "gpu" && choice.probe && ctx.simRef.current) {
      const measured = probeGpuStepMs(ctx.simRef.current);
      if (measured !== null && measuredStepOverBudget(measured)) {
        console.log(
          `[Basalt Graph] ${g.node_count} nodes: measured GPU step ${measured.toFixed(1)}ms over the frame budget — falling back to the WASM worker`,
        );
        ctx.simRef.current.dispose();
        ctx.simRef.current = null;
        ctx.rendererRef.current?.setSimSource(null);
        if (!ctx.workerRef.current) startWorker();
        ctx.rebuildRef.current();
      }
    }
  };

  const failSnapshot = (failure: GraphSnapshotFailure): void => {
    if (failure.kind === "outcome") {
      const message = `${failure.code}: ${failure.message}`;
      console.error("[graph] get_graph failed:", {
        code: failure.code,
        message: failure.message,
      });
      ctx.setError(message);
      emitGraphError(message);
      ctx.setLoaded(true);
      return;
    }
    console.error("[graph] get_graph failed:", failure.error);
    clearGraphData();
    const message =
      failure.error instanceof Error
        ? failure.error.message
        : String(failure.error);
    ctx.setError(message);
    emitGraphError(message);
    ctx.setLoaded(true);
  };

  // `bulk.get_graph` has no signal parameter; the snapshot loader sequence
  // drops superseded responses.
  const snapshotLoader = createGraphSnapshotLoader({
    fetchSnapshot: () => getViewEndpoints().bulk.get_graph(),
    commit: commitSnapshot,
    fail: failSnapshot,
  });

  const startLoad = (): Promise<void> => {
    stopTimelapse(ctx);
    return snapshotLoader.load();
  };

  const refreshScheduler = new RunOnceScheduler(() => {
    if (!isVisible()) {
      // Hidden leaf: defer the pull to the next visible transition instead
      // of fetching and rebuilding a graph nobody can see.
      pendingRefresh = true;
      return;
    }
    ctx.setLoaded(false);
    void startLoad();
  }, 150);

  void startLoad();
  const unlisten = ctx.onFileChanged?.(() => {
    if (!isVisible()) {
      pendingRefresh = true;
      return;
    }
    refreshScheduler.schedule();
  });
  // Indexing settled (indexing-complete, or a reset during indexing): the
  // held snapshot predates the completed index, so clear it and fetch a
  // fresh one. The fresh load aborts the in-flight fetch's controller.
  const unlistenSettled = ctx.onIndexingSettled?.(() => {
    if (!isVisible()) {
      pendingRefresh = true;
      return;
    }
    refreshScheduler.cancel();
    clearGraphData();
    ctx.setError(null);
    ctx.setLoaded(false);
    void startLoad();
  });

  // Visible again: flush a refresh deferred while hidden (pull-on-visible).
  const onVisibility = (visible: boolean): void => {
    if (!visible || !pendingRefresh) return;
    pendingRefresh = false;
    ctx.setLoaded(false);
    void startLoad();
  };
  ctx.visibilityListenersRef?.current.add(onVisibility);

  return {
    destroy: () => {
      snapshotLoader.dispose();
      refreshScheduler.dispose();
      ctx.visibilityListenersRef?.current.delete(onVisibility);
      ctx.workerRef.current?.terminate();
      ctx.workerRef.current = null;
      unlisten?.();
      unlistenSettled?.();
      ctx.simRef.current?.dispose();
      ctx.simRef.current = null;
    },
  };
}
