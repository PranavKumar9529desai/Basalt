/**
 * Graph and canvas state tools extracted from `registry.ts` to keep the
 * registry concise.
 */
import { commandService } from "@workspace/commands";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining nodeKinds module only; the canvas barrel pulls CanvasView and xyflow into the entry graph
import { classifyFileType } from "../../../features/canvas/lib/nodeKinds";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the leaf commands module only; the feature barrel pulls the heavy leaf view into the entry graph
import { getActiveCanvas } from "../../../features/canvas/lib/commands";
import { graphBenchHandle } from "../../../features/graph";
import { getAppRuntime } from "../../actions/appRuntimeRef";

const CANVAS_FILE_SAMPLE = 10;

export async function graphOpen(): Promise<unknown> {
  if (!commandService.execute("graph:open")) {
    throw new Error("graph:open is unavailable");
  }
  const workspace = getAppRuntime()?.workspace;
  const graphLeaves = workspace?.getLeavesOfType("graph") ?? [];
  const tabId =
    graphLeaves.find((leaf) => leaf === workspace?.activeLeaf)?.id ??
    graphLeaves[0]?.id;
  return { tabId: tabId ?? "", viewType: "graph" };
}

export async function graphState(args: {
  paths?: unknown;
  sample?: number;
  revealed?: boolean;
}): Promise<unknown> {
  const handle = graphBenchHandle();
  if (!handle) return { open: false };
  const frame = handle.frame();
  const requestedPaths = Array.isArray(args.paths)
    ? args.paths.filter((p): p is string => typeof p === "string")
    : [];
  const sampleCount = args.sample ?? 0;
  const revealedOnly = args.revealed ?? false;
  const sample =
    handle.sample && (requestedPaths.length > 0 || sampleCount > 0)
      ? handle.sample(requestedPaths, sampleCount, revealedOnly)
      : [];
  let bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  } | null = null;
  if (frame) {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < frame.nodeCount; i++) {
      const x = frame.positions[i * 2];
      const y = frame.positions[i * 2 + 1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (
      Number.isFinite(minX) &&
      Number.isFinite(minY) &&
      Number.isFinite(maxX) &&
      Number.isFinite(maxY)
    ) {
      bounds = { minX, minY, maxX, maxY };
    }
  }
  const mapScene = handle.map?.() ?? null;
  return {
    open: true,
    mode: mapScene ? "map" : "classic",
    map: mapScene
      ? {
          lens: mapScene.lens,
          areaCount: mapScene.areas.length,
          areaLinkCount: mapScene.edgeWeights.length,
          visibleLeafCount: mapScene.visibleNotes,
          expandedAreas: 0,
        }
      : null,
    nodeCount: frame?.nodeCount ?? 0,
    alpha: frame?.alpha ?? null,
    settled: handle.isSettled?.(0.002) ?? false,
    view: handle.view(),
    bounds,
    sample,
    progression: handle.progression?.() ?? null,
    renderStats: handle.renderStats?.() ?? null,
  };
}

export async function graphRefit(): Promise<unknown> {
  const handle = graphBenchHandle();
  if (!handle?.refit) throw new Error("graph_refit requires a mounted graph");
  handle.refit();
  return { refit: true };
}

export function canvasState(): unknown {
  const handle = getActiveCanvas();
  if (!handle) return { open: false };
  const nodes = handle.scene.nodes;
  const files = nodes
    .filter((node) => node.type === "canvasFile")
    .slice(0, CANVAS_FILE_SAMPLE)
    .map((node) => {
      const path = typeof node.data.file === "string" ? node.data.file : "";
      return {
        id: node.id,
        path,
        fileType:
          typeof node.data.fileType === "string"
            ? node.data.fileType
            : classifyFileType(path),
      };
    });
  return { open: true, nodeCount: nodes.length, files };
}
