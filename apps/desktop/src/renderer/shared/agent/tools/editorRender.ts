/**
 * `editor_render_state` — report mounted editor render evidence: KaTeX blocks,
 * Mermaid readiness/trust guard, loaded images, Excalidraw canvas, embed SVGs,
 * scroll metrics and window visibility, with an optional vault trust action.
 */
import { getEditorControllerRegistry } from "../../../features/editor/runtime";
import type { EditorView } from "@codemirror/view";
import { getAppRuntime } from "../../actions/appRuntimeRef";
import { leafPath } from "../../actions/workspaceLeaves";
import { resolveActiveController } from "../../actions/activeEditor";
import { getActiveNote } from "../../hooks/useActiveNote";
import {
  getHostPresentation,
  getOptionalHostPresentation,
} from "../../app/hostPresentation";
import { rectBox } from "./motionEvidence";
import { waitForConditionSafe } from "./visibility";

interface RenderTarget {
  path: string | null;
  viewType: string | null;
  view: EditorView | null;
  root: HTMLElement;
}

function resolveTarget(path: string | undefined): RenderTarget {
  const runtime = getAppRuntime();
  const workspace = runtime?.workspace;
  const registry = getEditorControllerRegistry();
  if (path) {
    const leaf =
      workspace
        ?.getAllLeaves()
        .find((candidate) => leafPath(candidate) === path) ?? null;
    const controller =
      (leaf ? registry?.get(leaf.id) : undefined) ??
      registry?.findByPath(path) ??
      null;
    const view = controller?.getView?.() ?? null;
    const root = (view?.dom as HTMLElement | undefined) ?? leaf?.contentEl ?? null;
    if (!root) {
      throw new Error(
        `editor_render_state: no editor or leaf for "${path}". Open the note in a tab, then retry.`,
      );
    }
    return { path, viewType: leaf?.viewType ?? null, view, root };
  }
  const activeLeaf = workspace?.activeLeaf ?? null;
  const controller =
    (activeLeaf ? registry?.get(activeLeaf.id) : undefined) ??
    resolveActiveController() ??
    null;
  const view = controller?.getView?.() ?? null;
  const note = getActiveNote();
  const resolvedPath = note?.path ?? (activeLeaf ? leafPath(activeLeaf) : null) ?? null;
  const root =
    (view?.dom as HTMLElement | undefined) ?? activeLeaf?.contentEl ?? null;
  if (!root) {
    throw new Error(
      "editor_render_state: no active editor or leaf to inspect. Open a note first.",
    );
  }
  return {
    path: resolvedPath || null,
    viewType: activeLeaf?.viewType ?? null,
    view,
    root,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function readTrustSetting(): boolean | null {
  try {
    const host = getOptionalHostPresentation();
    if (!host) return null;
    return host.settingsData.getRaw("mermaidVaultTrust") === true;
  } catch {
    return null;
  }
}

async function applyTrustVault(): Promise<void> {
  const host = getHostPresentation();
  host.settingsData.set("mermaidVaultTrust", true);
  try {
    const editor = await import("@workspace/editor");
    editor.clearMermaidCache();
    document.dispatchEvent(new Event(editor.MERMAID_APPEARANCE_EVENT));
  } catch {
    document.dispatchEvent(new Event("basalt:mermaid-appearance"));
  }
}

function collectImages(root: HTMLElement) {
  const images = Array.from(root.querySelectorAll<HTMLImageElement>("img")).filter(
    (image) =>
      !image.classList.contains("cm-widgetBuffer") &&
      (image.getAttribute("src") ?? "").trim().length > 0,
  );
  let loaded = 0;
  let pending = 0;
  let broken = 0;
  for (const image of images) {
    if (!image.complete) {
      pending += 1;
      continue;
    }
    if (image.naturalWidth > 0) loaded += 1;
    else broken += 1;
  }
  return {
    total: images.length,
    loaded,
    pending,
    broken,
    items: images.slice(0, 20).map((image) => ({
      src: (image.getAttribute("src") ?? "").slice(0, 120),
      alt: image.getAttribute("alt"),
      complete: image.complete,
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
    })),
  };
}

function collectMath(root: HTMLElement) {
  const blocks = root.querySelectorAll(".cm-math-block");
  const inline = root.querySelectorAll(".cm-math-inline");
  const katex = root.querySelectorAll(".katex");
  const loading = root.querySelectorAll(".cm-math-loading");
  const errors = root.querySelectorAll(".cm-math-error");
  let renderedBlocks = 0;
  for (const block of Array.from(blocks)) {
    if (block.querySelector(".katex")) renderedBlocks += 1;
  }
  return {
    blocks: blocks.length,
    renderedBlocks,
    inline: inline.length,
    katex: katex.length,
    loading: loading.length,
    errors: errors.length,
  };
}

function collectMermaid(root: HTMLElement) {
  const containers = Array.from(
    root.querySelectorAll<HTMLElement>(".cm-mermaid-container"),
  );
  let svgReady = 0;
  let pending = 0;
  let errors = 0;
  let guarded = 0;
  for (const container of containers) {
    const hasSvg =
      container.querySelector(".cm-mermaid-svg svg, svg.pele") !== null;
    const isGuarded =
      container.classList.contains("is-guarded") ||
      container.querySelector(".mermaid-guard-header") !== null;
    const hasError = container.querySelector(".cm-mermaid-error") !== null;
    const hasLoading = container.querySelector(".cm-mermaid-loading") !== null;
    if (isGuarded) guarded += 1;
    if (hasError) errors += 1;
    if (hasSvg && !isGuarded) svgReady += 1;
    else if (!hasSvg && !isGuarded && !hasError) pending += 1;
    else if (hasLoading && !hasSvg) pending += 1;
  }
  const standaloneSvg = root.querySelectorAll(
    ".cm-mermaid-svg svg, .cm-mermaid-container svg.pele",
  ).length;
  const svgReadyTotal = Math.max(svgReady, standaloneSvg);
  const guardHeaderEl = root.querySelector<HTMLElement>(".mermaid-guard-header");
  const guardButtonEl = root.querySelector<HTMLElement>(".mermaid-guard-btn");
  const guardHeaders = root.querySelectorAll(".mermaid-guard-header").length;
  const guardButtons = root.querySelectorAll(".mermaid-guard-btn").length;
  const trustBanner = {
    visible: guardHeaders > 0 || guarded > 0,
    guarded,
    guardHeaders,
    guardButtons,
    title:
      root.querySelector<HTMLElement>(".mermaid-guard-title")?.textContent?.trim() ??
      null,
    buttonLabel: guardButtonEl?.textContent?.trim() ?? null,
    box: rectBox(guardHeaderEl),
  };
  return {
    blocks: containers.length,
    svgReady: svgReadyTotal,
    pending,
    errors,
    guarded,
    loading: root.querySelectorAll(".cm-mermaid-loading").length,
    trustBanner,
  };
}

function collectEmbeds(root: HTMLElement) {
  const drawingSvgs = root.querySelectorAll(".cm-embed-drawing-svg svg");
  const mediaSvgs = root.querySelectorAll(".cm-embed-media svg");
  const genericSvgs = root.querySelectorAll(".cm-embed svg");
  const ids = new Set<Element>();
  for (const svg of [...drawingSvgs, ...mediaSvgs, ...genericSvgs]) ids.add(svg);
  return {
    svgs: ids.size,
    drawingSvgs: drawingSvgs.length,
    mediaSvgs: mediaSvgs.length,
    loading: root.querySelectorAll(
      ".cm-embed-drawing-loading, .cm-embed-media-loading",
    ).length,
  };
}

function collectExcalidraw(root: HTMLElement) {
  const canvases = new Set<Element>();
  for (const canvas of root.querySelectorAll(
    "canvas.excalidraw__canvas, .basalt-drawing canvas, .excalidraw canvas",
  )) {
    canvases.add(canvas);
  }
  const drawingRoots = root.querySelectorAll(".basalt-drawing, .excalidraw");
  const canvasList = [...canvases].map((canvas) => {
    const el = canvas as HTMLCanvasElement;
    return {
      width: typeof el.width === "number" ? el.width : 0,
      height: typeof el.height === "number" ? el.height : 0,
      box: rectBox(el),
    };
  });
  return {
    present: drawingRoots.length > 0 || canvases.size > 0,
    canvasCount: canvases.size,
    canvases: canvasList.slice(0, 10),
  };
}

function collectScroll(view: EditorView | null, root: HTMLElement) {
  const scrollEl =
    (view?.scrollDOM as HTMLElement | undefined) ??
    root.querySelector<HTMLElement>(".cm-scroller") ??
    root;
  const contentHeightRaw =
    view && typeof (view as unknown as { contentHeight?: unknown }).contentHeight === "number"
      ? (view as unknown as { contentHeight: number }).contentHeight
      : scrollEl.scrollHeight;
  return {
    scrollTop: round2(scrollEl.scrollTop),
    scrollLeft: round2(scrollEl.scrollLeft),
    scrollHeight: round2(scrollEl.scrollHeight),
    scrollWidth: round2(scrollEl.scrollWidth),
    clientHeight: round2(scrollEl.clientHeight),
    clientWidth: round2(scrollEl.clientWidth),
    contentHeight: round2(contentHeightRaw),
  };
}

export async function editorRenderState(args: {
  path?: string;
  trustVault?: boolean;
}): Promise<unknown> {
  const target = resolveTarget(args.path?.trim() || undefined);
  let trustedAction = false;
  if (args.trustVault === true) {
    await applyTrustVault();
    trustedAction = true;
    await waitForConditionSafe(
      () =>
        target.root.querySelector(".cm-mermaid-container.is-guarded") === null &&
        target.root.querySelector(".mermaid-guard-header") === null,
      "editor_render_state",
      1200,
    );
  }
  const math = collectMath(target.root);
  const mermaid = collectMermaid(target.root);
  const images = collectImages(target.root);
  const embeds = collectEmbeds(target.root);
  const excalidraw = collectExcalidraw(target.root);
  const scroll = collectScroll(target.view, target.root);
  const visibilityState =
    typeof document.visibilityState === "string" && document.visibilityState
      ? document.visibilityState
      : document.hidden
        ? "hidden"
        : "visible";
  const hasFocus =
    typeof document.hasFocus === "function" ? document.hasFocus() : false;
  const vaultTrusted = readTrustSetting();
  return {
    path: target.path,
    viewType: target.viewType,
    hasEditor: Boolean(target.view),
    math,
    katexBlocks: math.blocks,
    katexInline: math.inline,
    katexLoading: math.loading,
    katexErrors: math.errors,
    mermaid,
    mermaidSvgReady: mermaid.svgReady,
    mermaidPending: mermaid.pending,
    mermaidErrors: mermaid.errors,
    trustBanner: mermaid.trustBanner,
    images,
    loadedImages: images.loaded,
    embeds,
    embedSvgs: embeds.svgs,
    excalidraw,
    excalidrawCanvas: excalidraw.canvasCount,
    scrollTop: scroll.scrollTop,
    scroll,
    metrics: scroll,
    visibilityState,
    hidden: Boolean(document.hidden),
    hasFocus,
    vaultTrusted,
    trustVaultAction: trustedAction,
  };
}
