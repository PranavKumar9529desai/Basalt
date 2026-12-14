import { RunOnceScheduler } from "@workspace/utils";
import { bulk } from "@workspace/platform";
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
export interface Loader {
  destroy: () => void;
}

/** Above this full-graph size the parallel GPU link step diverges; use the CPU reference. */
const GPU_NODE_LIMIT = 10_000;

/**
 * Fetch the initial snapshot, choose the stable engine for its size, and
 * subscribe to vault changes. The worker stays a dynamic
 * `new Worker(new URL(...))` import, so main-thread code has no static
 * bundle of it.
 */
export function initLoader(ctx: EngineContext): Loader {
  const startWorker = (): Worker => {
    const worker = new Worker(new URL("../../lib/graphWorker.ts", import.meta.url), {
      type: "module",
    });
    ctx.workerRef.current = worker;
    worker.onerror = (err) => {
      console.error("[graphWorker error]", err);
      ctx.setError(err.message || "Graph worker error");
      emitGraphError(err.message || "Graph worker error");
    };
    worker.onmessage = (e: MessageEvent) => {
      const data = e.data;
      if ("action" in data) {
        ctx.setError(data.message);
        emitGraphError(data.message);
        return;
      }
      const prev = ctx.frameRef.current;
      // A newer sim frame supersedes the previous one — return its transferred
      // position buffer to the worker's recycled pool so ticks stop allocating
      // a fresh ArrayBuffer per frame (the pool exists but nothing fed it).
      if (prev && prev.positions && prev.positions.buffer.byteLength > 0) {
        worker.postMessage({ action: "recycle", buffer: prev.positions.buffer }, [
          prev.positions.buffer,
        ]);
      }
      ctx.frameRef.current = data;
      emitGraphFrame(data);
      ctx.dirtyRef.current = true;
      if (data.alpha <= 0.002) {
        ctx.onSettledRef.current?.(data.positions);
      }
    };
    return worker;
  };

  const clearGraphData = (): void => {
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
    const g = decodeBinaryGraphSnapshot(buf);
    if (g.node_count === 0) {
      throw new Error("No notes are available to graph");
    }
    if (g.node_count > GPU_NODE_LIMIT && ctx.simRef.current) {
      ctx.simRef.current.dispose();
      ctx.simRef.current = null;
      ctx.rendererRef.current?.setSimSource(null);
      console.log(
        `[Basalt Graph] ${g.node_count} nodes > ${GPU_NODE_LIMIT}: using the CPU reference (parallel GPU links diverge at this scale)`,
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
    fetchSnapshot: () => bulk.get_graph(),
    commit: commitSnapshot,
    fail: failSnapshot,
  });

  const startLoad = (): Promise<void> => {
    stopTimelapse(ctx);
    return snapshotLoader.load();
  };

  const refreshScheduler = new RunOnceScheduler(() => {
    ctx.setLoaded(false);
    void startLoad();
  }, 150);

  void startLoad();
  const unlisten = ctx.onFileChanged?.(() => {
    refreshScheduler.schedule();
  });
  // Indexing settled (indexing-complete, or a reset during indexing): the
  // held snapshot predates the completed index, so clear it and fetch a
  // fresh one. The fresh load aborts the in-flight fetch's controller.
  const unlistenSettled = ctx.onIndexingSettled?.(() => {
    refreshScheduler.cancel();
    clearGraphData();
    ctx.setError(null);
    ctx.setLoaded(false);
    void startLoad();
  });

  return {
    destroy: () => {
      snapshotLoader.dispose();
      refreshScheduler.dispose();
      ctx.workerRef.current?.terminate();
      ctx.workerRef.current = null;
      unlisten?.();
      unlistenSettled?.();
      ctx.simRef.current?.dispose();
      ctx.simRef.current = null;
    },
  };
}
