import { createIconSvg, resolveIconTarget } from "@workspace/icons";
import { cn } from "@workspace/ui/lib/utils";
import type { PreviewAlign, PreviewVariant, ViewServices } from "@workspace/app-api";
import { classifyPreviewEntry, emitPreviewEvent, loadDocumentPreview, type LoadedDocumentPreview } from "@workspace/ui/components/preview";
import { isMarkdownPath } from "@workspace/utils";
import type { MarkdownThumbnailRuntime } from "../../lib/markdownThumbnail";

const PAGE_VIRTUAL_WIDTH = 640;
const PAGE_DEFAULT_WIDTH_HINT = 220;

export interface NotePreviewOptions {
  path: string;
  version: string;
  cardWidth: number;
  align?: PreviewAlign;
  leafKind?: "markdown" | "drawing" | "canvas" | "kanban" | "calendar" | null;
  coverImageSrc?: string;
  thumbnailRuntime: MarkdownThumbnailRuntime;
  services?: ViewServices;
}

export interface NotePreviewHandle {
  readonly element: HTMLElement;
  update(next: Partial<NotePreviewOptions>): void;
  destroy(): void;
}

function iconEl(name: string | undefined, className: string, size: number) {
  if (!resolveIconTarget(name)) return null;
  return createIconSvg(name, { size, className });
}

function buildBadgePlaceholder(
  kind: string,
  label: string,
): HTMLElement {
  const root = document.createElement("div");
  root.dataset.notePreview = kind;
  root.dataset.assetBadge = kind;
  root.className =
    "flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-[var(--sat-text-muted)]";
  const iconName =
    kind === "pdf"
      ? "file-text"
      : kind === "image"
        ? "photo"
        : kind === "asset"
          ? "paperclip"
          : kind === "canvas"
            ? "layout-dashboard"
            : kind === "base"
              ? "table"
              : "file-text";
  const icon = iconEl(iconName, "size-6 opacity-60", 24);
  if (icon) root.appendChild(icon);
  const ext = document.createElement("span");
  ext.dataset.assetExtension = "";
  ext.className =
    "rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1.5 py-0.5 sat-type-micro font-semibold text-[var(--sat-text-secondary)]";
  ext.textContent = label;
  root.appendChild(ext);
  return root;
}

function buildEmptyPlaceholder(): HTMLElement {
  const root = document.createElement("div");
  root.dataset.notePreview = "empty";
  root.className =
    "flex h-full w-full flex-col items-center justify-center gap-1.5 p-4 text-[var(--sat-text-faint)]";
  const icon = iconEl("file-text", "size-6 opacity-40", 24);
  if (icon) root.appendChild(icon);
  const label = document.createElement("span");
  label.className = "sat-type-micro";
  label.textContent = "Empty note";
  root.appendChild(label);
  return root;
}

function buildLoadingPlaceholder(): HTMLElement {
  const root = document.createElement("div");
  root.dataset.notePreview = "loading";
  root.className =
    "flex h-full w-full flex-col gap-2 p-3 opacity-40";
  for (const widthClass of ["w-3/4", "w-full", "w-5/6"]) {
    const bar = document.createElement("div");
    bar.className = `h-2 rounded bg-[var(--sat-surface-3)] ${widthClass}`;
    root.appendChild(bar);
  }
  return root;
}

function buildStaticKindPlaceholder(
  viewType: string,
  label: string,
  services?: ViewServices,
): HTMLElement {
  const root = document.createElement("div");
  root.dataset.notePreview = viewType;
  root.className =
    "flex h-full w-full flex-col items-center justify-center gap-1.5 p-4 text-[var(--sat-text-muted)]";
  const glyph = services?.views?.get(viewType)?.glyph;
  const fallback =
    viewType === "canvas"
      ? "layout-dashboard"
      : viewType === "kanban"
        ? "kanban"
        : viewType === "calendar"
          ? "calendar-days"
          : viewType === "drawing"
            ? "pencil"
            : "file-text";
  const icon = iconEl(glyph ?? fallback, "size-6 opacity-50", 24);
  if (icon) root.appendChild(icon);
  const caption = document.createElement("span");
  caption.className = "sat-type-micro";
  caption.textContent = label;
  root.appendChild(caption);
  return root;
}

function buildCoverFrame(
  fit: "cover" | "page",
  align: PreviewAlign,
  className?: string,
): { frame: HTMLDivElement; inner: HTMLDivElement } {
  const frame = document.createElement("div");
  frame.dataset.previewFrame = fit;
  frame.dataset.previewAlign = align;
  frame.className = cn(
    fit === "cover"
      ? "relative h-full w-full overflow-hidden [&>img]:h-full [&>img]:w-full [&>img]:object-cover"
      : "relative h-full w-full overflow-hidden",
    className,
  );
  const inner = document.createElement("div");
  if (fit === "page") {
    inner.dataset.scaledPreview = "true";
    inner.className =
      "pointer-events-none select-none overflow-hidden";
    inner.style.width = `${PAGE_VIRTUAL_WIDTH}px`;
    inner.style.transformOrigin = "top left";
    frame.appendChild(inner);
  }
  return { frame, inner };
}

function setupPageSizing(
  frame: HTMLDivElement,
  inner: HTMLDivElement,
  widthHint: number,
): () => void {
  let observer: ResizeObserver | null = null;
  const apply = (measuredWidth: number, measuredHeight: number) => {
    const fallbackWidth =
      widthHint > 0 ? widthHint : PAGE_DEFAULT_WIDTH_HINT;
    const effectiveWidth = Math.max(
      80,
      (measuredWidth > 0 ? measuredWidth : fallbackWidth) - 2,
    );
    const scale = effectiveWidth / PAGE_VIRTUAL_WIDTH;
    const virtualHeight =
      measuredHeight > 0
        ? Math.max(240, Math.ceil(measuredHeight / scale))
        : Math.max(480, Math.ceil((effectiveWidth * 1.2) / scale));
    inner.style.height = `${virtualHeight}px`;
    inner.style.transform = `scale(${scale})`;
  };
  apply(widthHint, 0);
  const el = frame;
  if (typeof ResizeObserver !== "undefined") {
    const update = () => {
      const rect = el.getBoundingClientRect();
      apply(rect.width, rect.height);
    };
    update();
    observer = new ResizeObserver(update);
    observer.observe(el);
  }
  return () => observer?.disconnect();
}

/**
 * Native folder thumbnail/preview surface (ADR-0151). Mirrors the single
 * DocumentPreview classification and adapter dispatch without React, mounts
 * markdown thumbnails lazily into the view-owned CodeMirror runtime, and
 * releases every editor/observer on destroy or path change.
 */
export function mountNotePreview(
  parent: HTMLElement,
  initial: NotePreviewOptions,
): NotePreviewHandle {
  const root = document.createElement("div");
  root.className = "h-full w-full";
  parent.appendChild(root);

  let options: NotePreviewOptions = { ...initial };
  let destroyContent: () => void = () => {};
  let destroyed = false;

  const clearContent = () => {
    destroyContent();
    destroyContent = () => {};
    root.replaceChildren();
  };

  const renderImage = (
    src: string,
    assetPath: string,
    variant: PreviewVariant,
  ) => {
    const wrap = document.createElement("div");
    wrap.dataset.notePreview = "image";
    wrap.className = "h-full w-full overflow-hidden";
    const { frame } = buildCoverFrame("cover", "center");
    const img = document.createElement("img");
    img.src = src;
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    const onLoad = () => {
      emitPreviewEvent({
        stage: "settled",
        path: assetPath,
        viewType: "image",
        variant,
      });
    };
    const onError = () => {
      emitPreviewEvent({
        stage: "settled",
        path: assetPath,
        viewType: "image",
        variant,
        reason: "error",
      });
    };
    img.addEventListener("load", onLoad);
    img.addEventListener("error", onError);
    destroyContent = () => {
      img.removeEventListener("load", onLoad);
      img.removeEventListener("error", onError);
    };
    frame.appendChild(img);
    wrap.appendChild(frame);
    return wrap;
  };

  const renderMarkdownDocument = (
    element: HTMLElement,
    loaded: LoadedDocumentPreview,
    cacheKey: string,
    optionsAtLoad: NotePreviewOptions,
  ) => {
    const services = optionsAtLoad.services;
    const { frame, inner } = buildCoverFrame(
      "page",
      optionsAtLoad.align ?? "top",
    );
    frame.style.overflow = "hidden";
    const stopSizing = setupPageSizing(
      frame,
      inner,
      optionsAtLoad.cardWidth,
    );
    const host = document.createElement("div");
    host.dataset.notePreview = "markdown";
    host.className =
      "h-full w-full overflow-hidden text-[var(--sat-text-primary)]";
    inner.appendChild(host);
    element.appendChild(frame);

    let unmountThumb: (() => void) | null = null;
    let hostRemoved = false;
    destroyContent = () => {
      hostRemoved = true;
      unmountThumb?.();
      unmountThumb = null;
      stopSizing();
    };
    void import("../../lib/markdownThumbnail").then((mod) => {
      if (destroyed || hostRemoved) return;
      unmountThumb = mod.mountMarkdownThumbnail(
        host,
        {
          doc: loaded.truncatedBody,
          cacheKey,
          sourcePath: optionsAtLoad.path,
          resolveAsset: services?.resolveAsset,
          getDrawingSvg: services?.getDrawingSvg,
          resolveLinkTargetKind: services?.findLinkTarget
            ? (target, sourcePath) =>
                services.findLinkTarget(target, sourcePath)?.type ??
                "unresolved"
            : undefined,
          findLinkTarget: services?.findLinkTarget,
          readNoteText: services?.readPreviewText
            ? (target) =>
                services.readPreviewText!(target).catch(() => null)
            : undefined,
          isMermaidTrusted: services?.isMermaidTrusted,
          trustMermaidVault: services?.trustMermaidVault,
        },
        optionsAtLoad.thumbnailRuntime,
      );
    });
  };

  const renderDrawing = (
    element: HTMLElement,
    path: string,
    variant: PreviewVariant,
    align: PreviewAlign | undefined,
  ) => {
    const services = options.services;
    const placeholder = buildStaticKindPlaceholder("drawing", "Drawing", services);
    element.appendChild(placeholder);
    if (!services?.getDrawingSvg) return;
    let cancelled = false;
    destroyContent = () => {
      cancelled = true;
    };
    void services
      .getDrawingSvg(path)
      .then((svg) => {
        if (cancelled || destroyed || !svg) return;
        const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
        const svgEl = parsed.documentElement;
        if (svgEl.nodeName.toLowerCase() !== "svg") return;
        placeholder.replaceChildren();
        delete placeholder.dataset.notePreview;
        placeholder.dataset.notePreview = "drawing";
        placeholder.className =
          "relative flex h-full w-full flex-col overflow-hidden";
        const { frame, inner } = buildCoverFrame("cover", align ?? "center");
        frame.dataset.previewFrame = "contain";
        frame.className =
          "relative flex h-full w-full justify-center overflow-hidden items-center p-2";
        const stage = document.createElement("div");
        stage.className =
          "flex h-full w-full min-h-0 min-w-0 items-center justify-center overflow-hidden [&>svg]:block [&>svg]:h-full [&>svg]:w-full [&>svg]:max-h-full [&>svg]:max-w-full";
        svgEl.setAttribute("preserveAspectRatio", "xMidYMid meet");
        stage.appendChild(document.importNode(svgEl, true));
        inner.remove();
        frame.appendChild(stage);
        placeholder.appendChild(frame);
        emitPreviewEvent({
          stage: "settled",
          path,
          viewType: "drawing",
          variant,
        });
      })
      .catch(() => undefined);
  };

  const render = () => {
    clearContent();
    if (destroyed) return;
    const current = options;
    const services = options.services;
    const variant: PreviewVariant = "compact";
    const align = current.align;
    const classification = classifyPreviewEntry(current.path, current.leafKind);

    if (current.coverImageSrc) {
      const wrap = document.createElement("div");
      wrap.dataset.notePreview = "cover";
      wrap.className = "h-full w-full overflow-hidden";
      const { frame } = buildCoverFrame("cover", align ?? "center");
      const img = document.createElement("img");
      img.src = current.coverImageSrc;
      img.alt = "";
      img.loading = "lazy";
      frame.appendChild(img);
      wrap.appendChild(frame);
      root.appendChild(wrap);
      return;
    }

    if (classification.kind === "image") {
      const src = services?.resolveAsset?.(current.path);
      root.appendChild(
        src
          ? renderImage(src, current.path, variant)
          : buildBadgePlaceholder("image", classification.label),
      );
      return;
    }

    if (classification.kind === "badge") {
      root.appendChild(
        buildBadgePlaceholder(
          classification.badge.kind,
          classification.badge.label,
        ),
      );
      return;
    }

    const viewType = classification.viewType;
    if (viewType === "drawing") {
      renderDrawing(root, current.path, variant, align);
      return;
    }
    if (viewType !== "markdown") {
      root.appendChild(
        buildStaticKindPlaceholder(
          viewType,
          viewType.charAt(0).toUpperCase() + viewType.slice(1),
          services,
        ),
      );
      return;
    }

    root.appendChild(buildLoadingPlaceholder());
    const cacheKey = `${current.path}\0${current.version}`;
    let cancelled = false;
    const optionsAtLoad = current;
    const t0 = performance.now();
    destroyContent = () => {
      cancelled = true;
    };
    void loadDocumentPreview({
      path: current.path,
      leafKind: current.leafKind,
      services: services
        ? {
            views: services.views,
            readPreviewText: services.readPreviewText,
            classifyEntry: services.classifyEntry,
          }
        : undefined,
    }).then((result) => {
      if (cancelled || destroyed) return;
      emitPreviewEvent({
        stage: "load",
        path: current.path,
        viewType: result.viewType,
        variant,
        cached: false,
        durationMs: performance.now() - t0,
        bytes: result.rawContent.length,
      });
      clearContent();
      if (destroyed) return;
      if (result.viewType !== "markdown") {
        if (result.viewType === "drawing") {
          renderDrawing(root, current.path, variant, align);
        } else {
          root.appendChild(
            buildStaticKindPlaceholder(
              result.viewType,
              result.viewType.charAt(0).toUpperCase() +
                result.viewType.slice(1),
            ),
          );
        }
        return;
      }
      if (result.isEmpty) {
        root.appendChild(buildEmptyPlaceholder());
        return;
      }
      const element = document.createElement("div");
      element.className = "h-full w-full";
      root.appendChild(element);
      renderMarkdownDocument(element, result, cacheKey, optionsAtLoad);
    });
  };

  render();

  return {
    element: root,
    update(next) {
      if (destroyed) return;
      const prev = options;
      options = { ...options, ...next };
      const sizeChanged =
        prev.cardWidth !== options.cardWidth ||
        prev.align !== options.align;
      const contentChanged =
        prev.path !== options.path ||
        prev.version !== options.version ||
        prev.leafKind !== options.leafKind ||
        prev.coverImageSrc !== options.coverImageSrc;
      if (contentChanged || (sizeChanged && isMarkdownPath(options.path))) {
        render();
      } else if (sizeChanged) {
        // Page frames re-measure through their ResizeObserver; nothing to do.
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearContent();
      root.remove();
    },
  };
}
