import { EditorView } from "@codemirror/view";
import { createIconSvg } from "@workspace/icons";
import { resolveIconName } from "@workspace/icons";
import { basename, dirname } from "@workspace/utils";
import { buildLoadedPreview, classifyPreviewEntry } from "@workspace/ui/components/preview";
import type { ViewRegistryLike } from "../lib/leafIcon";

import { buildDecorations, setMatchDeco } from "../lib/preview/decorations";
import { cachedPreviewState } from "../lib/preview/state";
import { windowPreview } from "../lib/preview/window";
import type { MatchRow as MatchRowData } from "../lib/resultRows";
import { leafIconName } from "../lib/leafIcon";
import type { Highlight, PreviewDeps } from "../types";

export interface SearchPreviewState {
  selectedMatch: MatchRowData | undefined;
  query: string;
  previewPath: string | null;
  previewText: string | null;
  isPreviewLoading: boolean;
  previewError: string | null;
  previewDeps: PreviewDeps;
}

export interface SearchPreviewHandle {
  readonly element: HTMLDivElement;
  readonly focusTarget: HTMLDivElement;
  update(state: SearchPreviewState): void;
  destroy(): void;
}

export interface SearchPreviewOptions {
  onKeyDown: (event: KeyboardEvent) => void;
  views?: ViewRegistryLike;
  resolveAsset?: (path: string) => string | null | undefined;
}

const BADGE_ICON_NAMES: Record<string, string> = Object.freeze({
  pdf: "file-text",
  image: "photo",
  asset: "paperclip",
  file: "file-text",
});

function badgeIconName(kind: string, views?: ViewRegistryLike): string {
  if (kind === "canvas" || kind === "base") {
    const glyph = views?.get(kind)?.glyph;
    return resolveIconName(glyph) ?? "file-text";
  }
  return BADGE_ICON_NAMES[kind] ?? "file-text";
}

function createEmptyPane(): {
  element: HTMLDivElement;
  textEl: HTMLParagraphElement;
} {
  const element = document.createElement("div");
  element.className =
    "h-full flex flex-col items-center justify-center gap-2 px-6 text-center text-[var(--sat-text-muted)]";
  const iconWrap = document.createElement("div");
  iconWrap.className = "opacity-60";
  const icon = createIconSvg("file-search", {
    size: 32,
    className: "size-8",
  });
  if (icon) iconWrap.appendChild(icon);
  const textEl = document.createElement("p");
  textEl.className = "sat-type-body";
  element.append(iconWrap, textEl);
  return { element, textEl };
}

export function mountSearchPreview(
  options: SearchPreviewOptions,
): SearchPreviewHandle {
  const element = document.createElement("div");
  element.className = "flex flex-col min-h-0";

  const header = document.createElement("div");
  header.className =
    "flex h-10 shrink-0 items-center justify-between gap-3 px-5";
  const breadcrumb = document.createElement("div");
  breadcrumb.className =
    "flex items-center gap-1.5 sat-type-compact text-[var(--sat-text-muted)] truncate min-w-0";
  const lineEl = document.createElement("span");
  lineEl.className =
    "shrink-0 font-mono sat-type-micro tabular-nums text-[var(--sat-text-muted)]";
  header.append(breadcrumb, lineEl);

  const focusTarget = document.createElement("div");
  focusTarget.tabIndex = 0;
  focusTarget.setAttribute("aria-live", "polite");
  focusTarget.setAttribute("aria-label", "Search preview");
  focusTarget.className =
    "overflow-hidden flex-1 min-h-0 relative focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]";
  focusTarget.addEventListener("keydown", options.onKeyDown);

  const emptyPane = createEmptyPane();
  const loadedWrap = document.createElement("div");
  loadedWrap.className = "absolute inset-0";
  loadedWrap.hidden = true;
  focusTarget.append(emptyPane.element, loadedWrap);
  element.append(header, focusTarget);

  let view: EditorView | null = null;
  let editorWrapper: HTMLDivElement | null = null;
  let windowState: {
    path: string;
    startLine: number;
    endLine: number;
    text: string;
    isFullDoc: boolean;
  } | null = null;
  let currentDocPath: string | null = null;
  let currentText = "";
  let currentDeps: PreviewDeps | null = null;
  let scrollRaf = 0;
  let lastLoadedKey: string | null = null;
  let lastLoadedText: string | null = null;
  let lastPreviewDeps: PreviewDeps | null = null;
  let destroyed = false;

  const cancelScroll = () => {
    if (!scrollRaf) return;
    cancelAnimationFrame(scrollRaf);
    scrollRaf = 0;
  };

  const destroyEditor = () => {
    cancelScroll();
    view?.destroy();
    view = null;
    editorWrapper?.remove();
    editorWrapper = null;
    windowState = null;
    currentDocPath = null;
    currentText = "";
    currentDeps = null;
    lastLoadedKey = null;
  };

  const showEmpty = (text: string) => {
    if (emptyPane.textEl.textContent !== text) {
      emptyPane.textEl.textContent = text;
    }
    emptyPane.element.hidden = false;
    loadedWrap.hidden = true;
  };

  const updateEditor = (
    text: string,
    path: string,
    matchLine: number,
    highlights: Highlight[],
    deps: PreviewDeps,
  ) => {
    const current =
      windowState?.path === path ? windowState : undefined;
    const windowed = windowPreview(text, matchLine, highlights, current);
    windowState = {
      path,
      startLine: windowed.startLine,
      endLine: windowed.endLine,
      text: windowed.text,
      isFullDoc: windowed.isFullDoc,
    };

    if (!view) {
      editorWrapper = document.createElement("div");
      editorWrapper.className = "h-full w-full relative overflow-hidden";
      const host = document.createElement("div");
      host.className = "h-full w-full overflow-hidden";
      editorWrapper.appendChild(host);
      loadedWrap.replaceChildren(editorWrapper);
      view = new EditorView({
        parent: host,
        state: cachedPreviewState(windowed.text, path, deps),
      });
      currentDocPath = path;
      currentText = windowed.text;
      currentDeps = deps;
    } else if (
      currentText !== windowed.text ||
      currentDocPath !== path ||
      currentDeps !== deps
    ) {
      view.setState(cachedPreviewState(windowed.text, path, deps));
      currentDocPath = path;
      currentText = windowed.text;
      currentDeps = deps;
    }

    const doc = view.state.doc;
    const lineNo = Math.max(1, Math.min(windowed.matchLine, doc.lines));
    const line = doc.line(lineNo);
    const firstOffset = windowed.highlights[0]?.start ?? 0;
    const pos = Math.min(line.from + firstOffset, line.to);
    view.dispatch({
      effects: [
        setMatchDeco.of(
          buildDecorations(doc, windowed.matchLine, windowed.highlights),
        ),
      ],
    });

    cancelScroll();
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      const targetView = view;
      if (
        !targetView ||
        !targetView.scrollDOM.isConnected ||
        !targetView.state.doc.length
      ) {
        return;
      }
      const target = Math.min(pos, targetView.state.doc.length);
      targetView.dispatch({
        effects: [EditorView.scrollIntoView(target, { y: "center" })],
      });
    });
  };

  const renderBadge = (
    kind: string,
    label: string,
  ): void => {
    const wrap = document.createElement("div");
    wrap.setAttribute("data-note-preview", kind);
    wrap.setAttribute("data-asset-badge", kind);
    wrap.className =
      "flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-[var(--sat-text-muted)]";
    const icon = createIconSvg(badgeIconName(kind, options.views), {
      size: 24,
      className: "size-6 opacity-60",
    });
    if (icon) wrap.appendChild(icon);
    const ext = document.createElement("span");
    ext.setAttribute("data-asset-extension", "");
    ext.className =
      "rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1.5 py-0.5 sat-type-micro font-semibold text-[var(--sat-text-secondary)]";
    ext.textContent = label;
    wrap.appendChild(ext);
    loadedWrap.replaceChildren(wrap);
  };

  const renderEmptyNote = (): void => {
    const wrap = document.createElement("div");
    wrap.setAttribute("data-note-preview", "empty");
    wrap.className =
      "flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]";
    const icon = createIconSvg("file-text", {
      size: 32,
      className: "size-8 opacity-40",
    });
    if (icon) wrap.appendChild(icon);
    const text = document.createElement("span");
    text.className = "sat-type-compact";
    text.textContent = "Empty note";
    wrap.appendChild(text);
    loadedWrap.replaceChildren(wrap);
  };

  const updateHeader = (selected: MatchRowData | undefined) => {
    breadcrumb.replaceChildren();
    lineEl.hidden = true;
    lineEl.textContent = "";
    if (!selected) {
      const label = document.createElement("span");
      label.className = "truncate";
      label.textContent = "Preview";
      breadcrumb.appendChild(label);
      return;
    }
    const icon = createIconSvg(leafIconName(selected.file.path, selected.file.leafKind), {
      size: 14,
      className: "size-3.5 shrink-0 text-[var(--sat-text-muted)]",
    });
    if (icon) breadcrumb.appendChild(icon);
    const pathEl = document.createElement("span");
    pathEl.className = "truncate";
    const folder = dirname(selected.file.path);
    if (folder) {
      const folderEl = document.createElement("span");
      folderEl.className = "text-[var(--sat-text-muted)]";
      folderEl.textContent = `${folder.split("/").join(" / ")} / `;
      pathEl.appendChild(folderEl);
    }
    const fileEl = document.createElement("span");
    fileEl.className =
      "text-[var(--sat-text-primary)] font-medium";
    fileEl.textContent = basename(selected.file.path);
    pathEl.appendChild(fileEl);
    breadcrumb.appendChild(pathEl);
    if (selected.match.lineNumber > 0) {
      lineEl.hidden = false;
      lineEl.textContent = `Line ${selected.match.lineNumber}`;
    }
  };

  let selectedMatch: MatchRowData | undefined;

  const update = (state: SearchPreviewState): void => {
    if (destroyed) return;
    selectedMatch = state.selectedMatch;
    updateHeader(selectedMatch);
    const selected = selectedMatch;
    if (state.previewError) {
      destroyEditor();
      showEmpty(state.previewError);
      return;
    }
    if (!selected) {
      destroyEditor();
      showEmpty("Select a match to preview");
      return;
    }
    if (
      state.isPreviewLoading ||
      state.previewPath !== selected.file.path ||
      state.previewText === null
    ) {
      destroyEditor();
      showEmpty("Loading preview…");
      return;
    }

    emptyPane.element.hidden = true;
    loadedWrap.hidden = false;
    const path = selected.file.path;
    const text = state.previewText;
    const line = selected.match.lineNumber;
    const highlights = selected.match.highlights;
    const key = [
      path,
      selected.file.leafKind ?? "",
      line,
      highlights.map((h) => `${h.start}-${h.end}`).join(","),
    ].join("\u0000");
    if (
      lastLoadedKey === key &&
      lastLoadedText === text &&
      lastPreviewDeps === state.previewDeps &&
      (loadedWrap.childElementCount > 0 || view)
    ) {
      return;
    }
    lastLoadedKey = key;
    lastLoadedText = text;
    lastPreviewDeps = state.previewDeps;
    const classification = classifyPreviewEntry(path, selected.file.leafKind);
    if (classification.kind === "image") {
      destroyEditor();
      const src = options.resolveAsset?.(path);
      if (!src) {
        renderBadge("image", classification.label);
        return;
      }
      const wrap = document.createElement("div");
      wrap.setAttribute("data-note-preview", "image");
      wrap.className = "h-full w-full overflow-hidden";
      const frame = document.createElement("div");
      frame.className =
        "relative h-full w-full overflow-hidden [&>img]:h-full [&>img]:w-full [&>img]:object-cover [&>img]:object-center";
      const img = document.createElement("img");
      img.src = src;
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      frame.appendChild(img);
      wrap.appendChild(frame);
      loadedWrap.replaceChildren(wrap);
      return;
    }
    if (classification.kind === "badge") {
      destroyEditor();
      renderBadge(
        classification.badge.kind,
        classification.badge.label,
      );
      return;
    }
    const loaded = buildLoadedPreview(classification.viewType, text);
    if (loaded.isEmpty) {
      destroyEditor();
      renderEmptyNote();
      return;
    }
    updateEditor(text, path, line, highlights, state.previewDeps);
  };

  return {
    element,
    focusTarget,
    update,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      destroyEditor();
      element.remove();
    },
  };
}
