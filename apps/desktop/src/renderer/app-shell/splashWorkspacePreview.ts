import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createStandaloneLivePreviewExtensions } from "@workspace/editor";
import { createIconSvg } from "@workspace/icons";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import {
  PREVIEW_SAMPLE_NOTES,
  runPreviewDqlQuery,
  type PreviewSampleNote,
} from "./splashPreviewNotes";

export { PREVIEW_SAMPLE_NOTES, type PreviewSampleNote };

export const PREVIEW_VIRTUAL_WIDTH = 1240;
export const PREVIEW_VIRTUAL_HEIGHT = 780;
export const PREVIEW_MIN_SCALE = 0.45;
export const PREVIEW_MAX_SCALE = 0.92;
export const PREVIEW_HIDE_BREAKPOINT_PX = 860;

function unclampedPreviewScale(slotWidth: number, slotHeight: number): number {
  if (slotWidth <= 0 || slotHeight <= 0) return PREVIEW_MIN_SCALE;
  return Math.min(
    slotWidth / PREVIEW_VIRTUAL_WIDTH,
    slotHeight / PREVIEW_VIRTUAL_HEIGHT,
  );
}

export function computePreviewScale(
  slotWidth: number,
  slotHeight: number,
): number {
  if (slotWidth <= 0 || slotHeight <= 0) return PREVIEW_MIN_SCALE;
  return Math.min(
    PREVIEW_MAX_SCALE,
    Math.max(PREVIEW_MIN_SCALE, unclampedPreviewScale(slotWidth, slotHeight)),
  );
}

export interface SplashWorkspacePreviewHandle {
  readonly element: HTMLDivElement;
  readonly frameEl: HTMLDivElement;
  readonly view: EditorView;
  getActiveNoteId(): string;
  selectNote(noteId: string): void;
  getScale(): number;
  isHidden(): boolean;
  updateLayout(slotWidth: number, slotHeight: number, windowWidth?: number): void;
  destroy(): void;
}

function makeRibbonIcon(
  name: "files" | "search" | "git-fork" | "bookmark" | "calendar" | "settings",
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className =
    "flex size-7 items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)]";
  if (name === "files") {
    wrap.className =
      "flex size-7 items-center justify-center rounded-[var(--sat-radius-sm)] bg-[var(--sat-wash-active)] text-[var(--sat-text-primary)]";
  }
  const icon = createIconSvg(name, { size: 15, stroke: 1.75 });
  if (icon) {
    icon.setAttribute("aria-hidden", "true");
    wrap.appendChild(icon);
  }
  return wrap;
}

function buildSampleEditorState(
  note: PreviewSampleNote,
  readOnly = false,
  onOpenLink?: (name: string) => void,
): EditorState {
  const tokenStart = note.doc.indexOf(note.initialCursorToken);
  const anchor =
    !readOnly && tokenStart >= 0
      ? tokenStart + Math.min(3, note.initialCursorToken.length)
      : 0;
  return EditorState.create({
    doc: note.doc,
    selection: { anchor },
    extensions: [
      ...createStandaloneLivePreviewExtensions({
        runQuery: runPreviewDqlQuery,
        isMermaidTrusted: () => true,
        onOpenLink,
      }),
      ...(readOnly
        ? [EditorState.readOnly.of(true), EditorView.editable.of(false)]
        : []),
      EditorView.theme({
        "&": {
          height: "100%",
          backgroundColor: "transparent",
        },
        ".cm-scroller": {
          overflowY: "auto",
          overflowX: "hidden",
          padding: "28px 56px 56px",
        },
        ".cm-content": {
          margin: "0 auto",
          padding: "0",
        },
        ".cm-focused": {
          outline: "none",
        },
        ".cm-mermaid-container .cm-mermaid-svg > div": {
          opacity: "0",
          transition: "opacity 150ms ease",
        },
        ".cm-mermaid-container:hover .cm-mermaid-svg > div": {
          opacity: "1",
        },
      }),
    ],
  });
}

export function mountSplashWorkspacePreview(options: {
  readonly stageEl: HTMLElement;
  readonly onHiddenChange?: (hidden: boolean) => void;
}): SplashWorkspacePreviewHandle {
  let activeNote: PreviewSampleNote = PREVIEW_SAMPLE_NOTES[0]!;
  let readingMode = false;
  let currentScale = 0.72;
  let hidden = false;
  let destroyed = false;
  let pendingRaf = 0;

  const wrapper = document.createElement("div");
  wrapper.setAttribute("data-splash-preview", "");
  wrapper.setAttribute("aria-label", "Live Basalt workspace preview");
  wrapper.className = "flex h-full w-full items-end justify-end";

  // Edge-bleeding peeking workspace frame anchored to right & bottom edges.
  const frameEl = document.createElement("div");
  frameEl.setAttribute("data-splash-preview-frame", "");
  frameEl.className =
    "relative overflow-hidden rounded-tl-[12px] border-l border-t border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] shadow-[inset_0_1px_0_color-mix(in_oklch,var(--sat-text-primary)_6%,transparent),var(--sat-shadow-lg)]";
  frameEl.style.width = `${Math.round(PREVIEW_VIRTUAL_WIDTH * currentScale)}px`;
  frameEl.style.height = `${Math.round(PREVIEW_VIRTUAL_HEIGHT * currentScale)}px`;

  // Fixed native virtual viewport scaled uniformly. Do NOT pin will-change: transform
  // at rest so Chromium rasterizes scaled text crisply at native DPI.
  const virtualEl = document.createElement("div");
  virtualEl.setAttribute("data-splash-preview-virtual", "");
  virtualEl.className =
    "flex h-[780px] w-[1240px] flex-col overflow-hidden bg-[var(--sat-surface-2)] text-[var(--sat-text-primary)]";
  virtualEl.style.width = `${PREVIEW_VIRTUAL_WIDTH}px`;
  virtualEl.style.height = `${PREVIEW_VIRTUAL_HEIGHT}px`;
  virtualEl.style.transformOrigin = "top left";
  virtualEl.style.transform = `scale(${currentScale})`;

  const workspaceBody = document.createElement("div");
  workspaceBody.className = "flex min-h-0 flex-1";

  // Slim left icon ribbon
  const ribbon = document.createElement("aside");
  ribbon.setAttribute("aria-hidden", "true");
  ribbon.className =
    "flex w-10 shrink-0 flex-col items-center justify-between border-r border-[var(--sat-layout-border-subtle)] bg-[var(--sat-surface-2)] py-3";
  const ribbonTop = document.createElement("div");
  ribbonTop.className = "flex flex-col items-center gap-2";
  ribbonTop.append(
    makeRibbonIcon("files"),
    makeRibbonIcon("search"),
    makeRibbonIcon("git-fork"),
    makeRibbonIcon("bookmark"),
    makeRibbonIcon("calendar"),
  );
  const ribbonBottom = document.createElement("div");
  ribbonBottom.className = "flex flex-col items-center gap-2";
  ribbonBottom.appendChild(makeRibbonIcon("settings"));
  ribbon.append(ribbonTop, ribbonBottom);

  // Recessed file explorer sidedock
  const leftDock = document.createElement("aside");
  leftDock.className =
    "flex w-[220px] shrink-0 flex-col border-r border-[var(--sat-layout-border-subtle)] bg-[var(--sat-surface-2)]";

  const leftDockHeader = document.createElement("div");
  leftDockHeader.className =
    "flex h-9 shrink-0 items-center justify-between px-3 text-[var(--sat-text-muted)]";
  const leftDockTitle = document.createElement("span");
  leftDockTitle.className = "sat-type-compact font-medium text-[var(--sat-text-secondary)]";
  leftDockTitle.textContent = "Files";
  leftDockHeader.appendChild(leftDockTitle);

  const treeWrap = document.createElement("div");
  treeWrap.className = "flex flex-1 flex-col gap-0.5 px-2 pt-1";
  treeWrap.setAttribute("role", "tree");
  treeWrap.setAttribute("aria-label", "Preview notes");

  const folderRow = document.createElement("div");
  folderRow.className =
    "flex h-7 items-center gap-1.5 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact font-medium text-[var(--sat-text-secondary)]";
  const folderChevron = createIconSvg("chevron-down", { size: 13 });
  if (folderChevron) {
    folderChevron.setAttribute("aria-hidden", "true");
    folderChevron.classList.add("text-[var(--sat-text-faint)]", "shrink-0");
    folderRow.appendChild(folderChevron);
  }
  const folderLabel = document.createElement("span");
  folderLabel.textContent = "Guides";
  folderRow.appendChild(folderLabel);
  treeWrap.appendChild(folderRow);

  const noteButtons = new Map<string, ReturnType<typeof mountVanillaButton>>();

  const syncActiveChrome = () => {
    for (const note of PREVIEW_SAMPLE_NOTES) {
      const btn = noteButtons.get(note.id);
      if (!btn) continue;
      const active = note.id === activeNote.id;
      btn.element.setAttribute("aria-current", active ? "true" : "false");
      btn.element.className = active
        ? "flex h-7 w-full items-center justify-start gap-2 rounded-[var(--sat-radius-sm)] pl-6 pr-2 sat-type-compact font-medium text-[var(--sat-text-primary)] bg-[color-mix(in_oklch,var(--sat-accent-fill)_12%,transparent)] cursor-pointer text-left"
        : "flex h-7 w-full items-center justify-start gap-2 rounded-[var(--sat-radius-sm)] pl-6 pr-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-wash-hover)] cursor-pointer text-left";
    }
    tabTitleEl.textContent = activeNote.title;
    breadcrumbActiveEl.textContent = activeNote.title;
  };

  for (const note of PREVIEW_SAMPLE_NOTES) {
    const btn = mountVanillaButton({
      type: "button",
      ariaLabel: `Preview ${note.title}`,
      className:
        "flex h-7 w-full items-center justify-start gap-2 rounded-[var(--sat-radius-sm)] pl-6 pr-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-wash-hover)] cursor-pointer text-left",
      onClick: () => selectNote(note.id),
    });
    const fileIcon = createIconSvg("file-text", { size: 13 });
    if (fileIcon) {
      fileIcon.setAttribute("aria-hidden", "true");
      fileIcon.classList.add("shrink-0", "opacity-75");
      btn.element.appendChild(fileIcon);
    }
    const labelSpan = document.createElement("span");
    labelSpan.className = "truncate";
    labelSpan.textContent = note.title;
    btn.element.appendChild(labelSpan);
    noteButtons.set(note.id, btn);
    treeWrap.appendChild(btn.element);
  }

  leftDock.append(leftDockHeader, treeWrap);

  // Main editor pane
  const mainPane = document.createElement("div");
  mainPane.className = "flex min-w-0 flex-1 flex-col bg-[var(--sat-surface-1)]";

  // Connected top tab strip — intentionally NO duplicate window caption buttons.
  const tabStrip = document.createElement("div");
  tabStrip.setAttribute("data-splash-preview-tabs", "");
  tabStrip.className =
    "flex h-9 shrink-0 items-end gap-1 border-b border-[var(--sat-layout-border-subtle)] bg-[var(--sat-surface-2)] px-2 pt-1.5";

  const activeTab = document.createElement("div");
  activeTab.className =
    "relative -mb-px flex h-[30px] max-w-[200px] items-center gap-2 rounded-t-[var(--sat-radius-md)] border border-b-0 border-[var(--sat-layout-border-subtle)] bg-[var(--sat-surface-1)] px-3 text-[var(--sat-text-primary)]";
  const tabIcon = createIconSvg("file-text", { size: 13 });
  if (tabIcon) {
    tabIcon.setAttribute("aria-hidden", "true");
    tabIcon.classList.add("shrink-0", "text-[var(--sat-text-muted)]");
    activeTab.appendChild(tabIcon);
  }
  const tabTitleEl = document.createElement("span");
  tabTitleEl.className = "truncate sat-type-compact font-medium";
  tabTitleEl.textContent = activeNote.title;
  activeTab.appendChild(tabTitleEl);
  tabStrip.appendChild(activeTab);

  // Breadcrumb bar
  const breadcrumb = document.createElement("div");
  breadcrumb.className =
    "flex h-8 shrink-0 items-center justify-between bg-[var(--sat-surface-1)] px-4 sat-type-compact text-[var(--sat-text-muted)]";
  const breadcrumbLeft = document.createElement("div");
  breadcrumbLeft.className = "flex items-center gap-1.5";
  const backIcon = createIconSvg("arrow-left", { size: 13 });
  const fwdIcon = createIconSvg("arrow-right", { size: 13 });
  if (backIcon) {
    backIcon.setAttribute("aria-hidden", "true");
    backIcon.classList.add("opacity-45");
    breadcrumbLeft.appendChild(backIcon);
  }
  if (fwdIcon) {
    fwdIcon.setAttribute("aria-hidden", "true");
    fwdIcon.classList.add("opacity-30", "mr-2");
    breadcrumbLeft.appendChild(fwdIcon);
  }
  const crumbFolder = document.createElement("span");
  crumbFolder.textContent = "Guides";
  const crumbSlash = document.createElement("span");
  crumbSlash.className = "opacity-45";
  crumbSlash.textContent = "/";
  const breadcrumbActiveEl = document.createElement("span");
  breadcrumbActiveEl.className = "text-[var(--sat-text-primary)] font-medium";
  breadcrumbActiveEl.textContent = activeNote.title;
  breadcrumbLeft.append(crumbFolder, crumbSlash, breadcrumbActiveEl);

  const breadcrumbRight = document.createElement("div");
  breadcrumbRight.className = "flex items-center gap-2";
  const interactiveCue = document.createElement("span");
  interactiveCue.className = "sat-type-label text-[var(--sat-text-faint)]";
  interactiveCue.textContent = "Interactive preview";

  const modeBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Toggle reading view",
    className:
      "inline-flex size-6 items-center justify-center rounded-[4px] text-[var(--sat-text-muted)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] cursor-pointer",
    onClick: () => {
      readingMode = !readingMode;
      const currentDoc = view.state.doc.toString();
      const updatedNote: PreviewSampleNote = { ...activeNote, doc: currentDoc };
      view.setState(buildSampleEditorState(updatedNote, readingMode, openPreviewLink));
      syncModeIcon();
      view.requestMeasure();
    },
  });
  const syncModeIcon = () => {
    modeBtn.element.replaceChildren();
    const icon = createIconSvg(readingMode ? "pen-line" : "book", { size: 13 });
    if (icon) {
      icon.setAttribute("aria-hidden", "true");
      modeBtn.element.appendChild(icon);
    }
    modeBtn.update({
      ariaLabel: readingMode ? "Switch to live preview" : "Switch to reading view",
    });
    interactiveCue.textContent = readingMode ? "Reading view" : "Interactive preview";
  };
  syncModeIcon();
  breadcrumbRight.append(interactiveCue, modeBtn.element);

  breadcrumb.append(breadcrumbLeft, breadcrumbRight);

  // Real CodeMirror 6 host
  const editorHost = document.createElement("div");
  editorHost.setAttribute("data-splash-preview-editor", "");
  editorHost.className = "relative min-h-0 flex-1 overflow-hidden bg-[var(--sat-surface-1)]";

  const openPreviewLink = (target: string) => {
    const lower = target.trim().toLowerCase();
    const match = PREVIEW_SAMPLE_NOTES.find(
      (n) =>
        n.id === lower ||
        n.title.toLowerCase() === lower ||
        n.filename.toLowerCase() === lower,
    );
    if (match) selectNote(match.id);
  };

  const view = new EditorView({
    state: buildSampleEditorState(activeNote, false, openPreviewLink),
    parent: editorHost,
  });

  // Floating status bar pill
  const statusBar = document.createElement("div");
  statusBar.setAttribute("aria-hidden", "true");
  statusBar.className =
    "pointer-events-none absolute bottom-3 right-4 flex items-center gap-1.5 rounded-full border border-[var(--sat-layout-border-subtle)] bg-[var(--sat-surface-2)] px-2.5 py-1 sat-type-label text-[var(--sat-text-muted)] shadow-[var(--sat-shadow-md)]";
  const statusDot = document.createElement("span");
  statusDot.className = "inline-block size-1.5 rounded-full bg-[var(--sat-state-success)]";
  const statusLabel = document.createElement("span");
  statusLabel.textContent = "Ready";
  statusBar.append(statusDot, statusLabel);

  mainPane.append(tabStrip, breadcrumb, editorHost);
  workspaceBody.append(ribbon, leftDock, mainPane);
  virtualEl.append(workspaceBody, statusBar);
  frameEl.appendChild(virtualEl);
  wrapper.appendChild(frameEl);

  const selectNote = (noteId: string) => {
    const next = PREVIEW_SAMPLE_NOTES.find((n) => n.id === noteId);
    if (!next || next.id === activeNote.id) return;
    activeNote = next;
    view.setState(buildSampleEditorState(next, readingMode, openPreviewLink));
    syncActiveChrome();
    view.requestMeasure();
  };

  const updateLayout = (
    slotWidth: number,
    slotHeight: number,
    windowWidth?: number,
  ) => {
    if (destroyed) return;
    const effectiveWindowWidth =
      windowWidth ?? (typeof window !== "undefined" ? window.innerWidth : slotWidth + 420);
    const unclamped = unclampedPreviewScale(slotWidth, slotHeight);
    const shouldHide =
      effectiveWindowWidth < PREVIEW_HIDE_BREAKPOINT_PX ||
      (slotWidth > 0 && slotHeight > 0 && unclamped < PREVIEW_MIN_SCALE);
    if (shouldHide !== hidden) {
      hidden = shouldHide;
      options.onHiddenChange?.(shouldHide);
    }
    wrapper.style.display = shouldHide ? "none" : "flex";
    if (shouldHide) return;

    const nextScale = computePreviewScale(slotWidth, slotHeight);
    currentScale = nextScale;
    const frameW = Math.round(PREVIEW_VIRTUAL_WIDTH * nextScale);
    const frameH =
      slotHeight > 0
        ? Math.max(Math.round(PREVIEW_VIRTUAL_HEIGHT * nextScale), Math.round(slotHeight))
        : Math.round(PREVIEW_VIRTUAL_HEIGHT * nextScale);
    const virtualH = Math.round(frameH / nextScale);
    frameEl.style.width = `${frameW}px`;
    frameEl.style.height = `${frameH}px`;
    virtualEl.style.height = `${virtualH}px`;
    virtualEl.style.transform = `scale(${nextScale})`;
    view.requestMeasure();
  };

  syncActiveChrome();

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver((entries) => {
      if (destroyed) return;
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (pendingRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(pendingRaf);
      }
      if (typeof requestAnimationFrame === "function") {
        pendingRaf = requestAnimationFrame(() => {
          pendingRaf = 0;
          updateLayout(width, height);
        });
      } else {
        updateLayout(width, height);
      }
    });
    resizeObserver.observe(options.stageEl);
  }

  // Initial synchronous layout pass from the stage box if already measured.
  const rect = options.stageEl.getBoundingClientRect();
  updateLayout(rect.width, rect.height);

  return {
    element: wrapper,
    frameEl,
    view,
    getActiveNoteId: () => activeNote.id,
    selectNote,
    getScale: () => currentScale,
    isHidden: () => hidden,
    updateLayout,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (pendingRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(pendingRaf);
      }
      resizeObserver?.disconnect();
      resizeObserver = null;
      modeBtn.destroy();
      for (const btn of noteButtons.values()) btn.destroy();
      noteButtons.clear();
      view.destroy();
      wrapper.remove();
    },
  };
}
