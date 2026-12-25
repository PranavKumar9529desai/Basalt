import type { BootResult } from "../features/vault";
import type { EscapeRootState, ReactEscapeRoot } from "./reactEscapeRoot";
import { forceLayoutFlush, ttiMark } from "./tti";

export interface WorkspaceFrameElements {
  readonly frameEl: HTMLDivElement;
  readonly captionSlot: HTMLDivElement;
  readonly workspaceHostEl: HTMLDivElement;
}

export interface SplashFrameElements {
  readonly frameEl: HTMLDivElement;
  readonly captionSlot: HTMLDivElement;
  readonly bodyEl: HTMLDivElement;
}

export interface EscapeRootSlot {
  render(state: EscapeRootState): Promise<void>;
  dispose(): void;
}

/**
 * Manages the single lazily loaded React escape root container owned by
 * `BasaltHost` (ADR-0149 / ADR-0151).
 */
export function createEscapeRootSlot(
  rootEl: HTMLElement | null,
  loadEscapeRoot: (containerEl: HTMLElement) => Promise<ReactEscapeRoot>,
  isDisposed: () => boolean,
): EscapeRootSlot {
  let containerEl: HTMLDivElement | null = null;
  let root: ReactEscapeRoot | null = null;
  let promise: Promise<ReactEscapeRoot> | null = null;

  const ensure = async (): Promise<ReactEscapeRoot | null> => {
    if (root) return root;
    if (!rootEl) return null;
    if (!containerEl) {
      const el = document.createElement("div");
      el.setAttribute("data-basalt-react-escape-root", "");
      el.style.display = "contents";
      containerEl = el;
      rootEl.appendChild(el);
    }
    if (!promise) {
      promise = loadEscapeRoot(containerEl);
    }
    const loaded = await promise;
    if (isDisposed()) {
      loaded.dispose();
      return null;
    }
    root = loaded;
    return loaded;
  };

  return {
    async render(state: EscapeRootState): Promise<void> {
      const loaded = await ensure();
      if (!loaded || isDisposed()) return;
      loaded.render(state);
    },
    dispose(): void {
      root?.dispose();
      root = null;
      promise = null;
      containerEl?.remove();
      containerEl = null;
    },
  };
}

/**
 * Create the imperative workspace shell frame hosting the caption gutter,
 * native window-controls slot, and the workspace tree mount container.
 */
export function createWorkspaceFrameElements(): WorkspaceFrameElements {
  const frameEl = document.createElement("div");
  frameEl.setAttribute("data-basalt-workspace-frame", "");
  frameEl.className =
    "relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--sat-surface-1)]";

  const captionWrap = document.createElement("div");
  captionWrap.className =
    "pointer-events-none absolute right-0 top-0 z-40 flex h-[var(--sat-chrome-header-height)] items-center";

  const gutter = document.createElement("div");
  gutter.setAttribute("aria-hidden", "true");
  gutter.setAttribute("data-caption-inset", "");
  gutter.className = "h-full w-[var(--sat-chrome-caption-gutter)] shrink-0";

  const captionSlot = document.createElement("div");
  captionSlot.setAttribute("data-basalt-caption-slot", "");
  captionSlot.className = "pointer-events-auto flex h-full items-center";

  captionWrap.append(gutter, captionSlot);

  const workspaceHostEl = document.createElement("div");
  workspaceHostEl.className =
    "horizontal-main-container flex min-h-0 min-w-0 flex-1";

  frameEl.append(captionWrap, workspaceHostEl);
  return { frameEl, captionSlot, workspaceHostEl };
}

/**
 * Create the imperative splash shell frame hosting the window drag region,
 * native window-controls slot, and native VaultSplash body container.
 */
export function createSplashFrameElements(): SplashFrameElements {
  const frameEl = document.createElement("div");
  frameEl.setAttribute("data-basalt-splash-frame", "");
  frameEl.className = "relative flex h-screen w-full flex-col";

  const dragRegion = document.createElement("div");
  dragRegion.setAttribute("aria-hidden", "true");
  dragRegion.className =
    "basalt-drag-region absolute inset-x-0 top-0 z-30 h-[var(--sat-chrome-header-height)]";

  const captionSlot = document.createElement("div");
  captionSlot.setAttribute("data-basalt-splash-caption-slot", "");
  captionSlot.className =
    "absolute right-0 top-0 z-40 flex h-[var(--sat-chrome-header-height)] items-center";

  const bodyEl = document.createElement("div");
  bodyEl.style.display = "contents";

  frameEl.append(dragRegion, captionSlot, bodyEl);
  return { frameEl, captionSlot, bodyEl };
}

/**
 * Emit stable TTI marks, schedule deferred preloads, and write the TTI report
 * on the first animation frame after boot resolves.
 */
export function recordBootTtiPaint(
  boot: BootResult,
  schedulePreloads: () => void,
  writeReport: (payload: {
    status: string;
    note_count: number;
    timings: Record<string, number>;
  }) => Promise<unknown> | void,
): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  ttiMark("mount_effect");
  ttiMark("show_resolved");
  forceLayoutFlush();
  ttiMark("layout_done");
  ttiMark(
    document.visibilityState === "visible" ? "doc_visible" : "doc_hidden",
  );
  ttiMark(document.hasFocus() ? "doc_focused" : "doc_unfocused");

  let probe1 = 0;
  let probe2 = 0;
  probe1 = window.setTimeout(() => {
    ttiMark("frame1_task0");
    probe2 = window.setTimeout(() => ttiMark("frame1_task1"), 0);
  }, 0);

  const rafId = requestAnimationFrame(() => {
    ttiMark("raf_frame1");
    ttiMark("frame1_start");
    ttiMark("workspace_painted");
    schedulePreloads();
    void writeReport({
      status: boot.status,
      note_count: boot.note_count,
      timings: boot.timings,
    });
  });

  return () => {
    window.clearTimeout(probe1);
    window.clearTimeout(probe2);
    cancelAnimationFrame(rafId);
  };
}
