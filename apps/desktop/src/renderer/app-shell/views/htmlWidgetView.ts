import { getLiveEndpoints } from "../../shared/session/liveEndpoints";
/**
 * Native imperative `BasaltView` host for `.html` widget assets (ADR-104,
 * ADR-0151). Mints opaque `widget://` URLs rather than `asset://`, renders
 * inside `sandbox="allow-scripts"`, and uses vanilla button primitives.
 */
import type { BasaltView, ViewMountContext } from "@workspace/app-api";
import { mintWidget, type DirectTransport, type EndpointTables } from "@workspace/platform";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { basename, DisposableStore } from "@workspace/utils/pure";
import { createNoteIOCache } from "../../features/editor/runtime";
import { getOptionalVaultPresentation } from "../../shared/app/vaultPresentation";
import {
  getOrCreateBootTransport,
} from "../../shared/session/bootTransport";

type MintState =
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "unavailable" };

type SourceState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; text: string }
  | { status: "error" };

export interface MountHtmlWidgetOptions {
  readonly path: string;
  readonly onOpenSystem?: () => void;
  readonly endpoints?: () => EndpointTables;
  readonly transport?: () => DirectTransport;
}

export interface HtmlWidgetHandle {
  update(next: { path?: string; onOpenSystem?: () => void }): void;
  onShow(): void;
  onHide(): void;
  destroy(): void;
}

const ACTION_BTN_CLASS =
  "inline-flex h-6 items-center justify-center rounded-[var(--sat-radius-md)] px-2 sat-type-compact font-medium transition-colors disabled:opacity-40 disabled:pointer-events-none";

function readPathFromState(state: unknown, fallback: string): string {
  if (state && typeof state === "object") {
    const value = (state as { path?: unknown }).path;
    if (typeof value === "string" && value.length > 0) return value;
  }
  return fallback;
}

/**
 * Mount the native HTML widget viewer into `containerEl`. Shared by both the
 * `BasaltView` factory and the temporary React `HtmlWidgetView` wrapper.
 */
export function mountHtmlWidgetView(
  containerEl: HTMLElement,
  options: MountHtmlWidgetOptions,
): HtmlWidgetHandle {
  const disposables = new DisposableStore();
  const getEndpoints = options.endpoints ?? getLiveEndpoints;
  const getTransport = options.transport ?? getOrCreateBootTransport;
  const fallbackCache = createNoteIOCache();

  let path = options.path;
  let onOpenSystem = options.onOpenSystem;
  let mint: MintState = { status: "loading" };
  let showSource = false;
  let source: SourceState = { status: "idle" };
  let requestedSourcePath: string | null = null;
  let mintEpoch = 0;
  let frameVersion = 0;
  let openSystemBtn: VanillaControl<VanillaButtonOptions> | null = null;
  let currentFrame: HTMLIFrameElement | null = null;
  let hidden = false;
  let pendingRender = false;
  let destroyed = false;

  const shell = document.createElement("div");
  shell.setAttribute("data-basalt-html-widget", "");
  shell.className = "flex h-full w-full flex-col";

  const header = document.createElement("div");
  header.className =
    "view-header relative flex h-[var(--sat-chrome-header-height)] shrink-0 items-center gap-2 border-b border-transparent bg-[var(--sat-editor-background)] px-3 text-[var(--sat-text-primary)]";

  const titleWrap = document.createElement("div");
  titleWrap.className =
    "flex min-w-0 items-center gap-2 sat-type-compact text-[var(--sat-text-muted)]";
  const kindLabel = document.createElement("span");
  kindLabel.className = "shrink-0 font-medium text-[var(--sat-text-primary)]";
  kindLabel.textContent = "HTML";
  const sandboxLabel = document.createElement("span");
  sandboxLabel.className = "shrink-0";
  sandboxLabel.textContent = "Sandboxed";
  const dot = document.createElement("span");
  dot.setAttribute("aria-hidden", "true");
  dot.textContent = "·";
  const noNetLabel = document.createElement("span");
  noNetLabel.className = "shrink-0";
  noNetLabel.textContent = "No network";
  titleWrap.append(kindLabel, sandboxLabel, dot, noNetLabel);

  const actionsWrap = document.createElement("div");
  actionsWrap.className = "ml-auto flex shrink-0 items-center gap-1";

  const sourceBtn = mountVanillaButton({
    type: "button",
    className: `${ACTION_BTN_CLASS} text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]`,
    onClick: () => {
      showSource = !showSource;
      if (showSource) ensureSourceLoaded();
      render();
    },
  });

  const reloadBtn = mountVanillaButton({
    type: "button",
    className: `${ACTION_BTN_CLASS} text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]`,
    onClick: () => {
      if (showSource || mint.status !== "ready") return;
      frameVersion += 1;
      renderBody(true);
    },
  });
  reloadBtn.element.textContent = "Reload";

  actionsWrap.append(sourceBtn.element, reloadBtn.element);
  header.append(titleWrap, actionsWrap);

  const body = document.createElement("div");
  body.className = "min-h-0 flex-1";
  shell.append(header, body);
  containerEl.replaceChildren(shell);

  const destroyOpenSystemBtn = () => {
    openSystemBtn?.destroy();
    openSystemBtn = null;
  };

  const renderHeaderControls = () => {
    sourceBtn.element.textContent = showSource ? "Preview" : "Source";
    sourceBtn.setAttributes({ "aria-pressed": showSource ? "true" : "false" });
    sourceBtn.element.className = showSource
      ? `${ACTION_BTN_CLASS} bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]`
      : `${ACTION_BTN_CLASS} text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]`;
    reloadBtn.update({ disabled: showSource || mint.status !== "ready" });
  };

  const renderFallback = (name: string, failed: boolean) => {
    destroyOpenSystemBtn();
    currentFrame = null;
    const wrap = document.createElement("div");
    wrap.className =
      "flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center";
    const message = document.createElement("span");
    message.className = "sat-type-compact text-[var(--sat-text-muted)]";
    message.textContent = failed
      ? `Could not load ${name}`
      : `No in-app preview for ${name}`;
    wrap.appendChild(message);
    if (onOpenSystem) {
      const btn = mountVanillaButton({
        type: "button",
        className:
          "inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
        onClick: () => onOpenSystem?.(),
      });
      btn.element.textContent = "Open in system app";
      openSystemBtn = btn;
      wrap.appendChild(btn.element);
    }
    body.replaceChildren(wrap);
  };

  const renderBody = (forceNewFrame = false) => {
    const name = basename(path);
    if (showSource) {
      destroyOpenSystemBtn();
      currentFrame = null;
      if (source.status === "ready") {
        const pre = document.createElement("pre");
        pre.className =
          "h-full w-full overflow-auto bg-[var(--sat-surface-1)] p-4 font-mono sat-type-label text-[var(--sat-text-primary)]";
        pre.textContent = source.text;
        body.replaceChildren(pre);
      } else {
        const message = document.createElement("div");
        message.className =
          "flex h-full w-full items-center justify-center p-6 text-center sat-type-compact text-[var(--sat-text-muted)]";
        message.textContent =
          source.status === "error"
            ? `Could not read ${name}`
            : "Loading source…";
        body.replaceChildren(message);
      }
      return;
    }

    if (mint.status === "loading") {
      destroyOpenSystemBtn();
      currentFrame = null;
      const loading = document.createElement("div");
      loading.className =
        "flex h-full w-full items-center justify-center p-6 text-center sat-type-compact text-[var(--sat-text-muted)]";
      loading.textContent = "Loading widget…";
      body.replaceChildren(loading);
      return;
    }

    if (mint.status === "unavailable") {
      renderFallback(name, false);
      return;
    }

    if (
      !forceNewFrame &&
      currentFrame &&
      currentFrame.parentElement === body &&
      currentFrame.getAttribute("src") === mint.url
    ) {
      return;
    }

    destroyOpenSystemBtn();
    const frame = document.createElement("iframe");
    frame.className = "h-full w-full border-0 bg-[var(--sat-surface-1)]";
    frame.setAttribute("src", mint.url);
    frame.setAttribute("title", name);
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("data-widget-frame-version", String(frameVersion));
    frame.addEventListener("error", () => {
      if (destroyed || currentFrame !== frame) return;
      renderFallback(name, true);
    });
    currentFrame = frame;
    body.replaceChildren(frame);
  };

  const render = () => {
    if (destroyed) return;
    if (hidden) {
      pendingRender = true;
      return;
    }
    pendingRender = false;
    renderHeaderControls();
    renderBody(false);
  };

  const startMint = () => {
    const epoch = ++mintEpoch;
    const targetPath = path;
    mint = { status: "loading" };
    render();
    void mintWidget(getEndpoints(), targetPath).then(
      (url) => {
        if (destroyed || epoch !== mintEpoch) return;
        mint = url ? { status: "ready", url } : { status: "unavailable" };
        render();
      },
      () => {
        if (destroyed || epoch !== mintEpoch) return;
        mint = { status: "unavailable" };
        render();
      },
    );
  };

  const ensureSourceLoaded = () => {
    if (!showSource || requestedSourcePath === path) return;
    const targetPath = path;
    requestedSourcePath = targetPath;
    source = { status: "loading" };
    const cache =
      getOptionalVaultPresentation()?.noteIoCache ?? fallbackCache;
    void cache.prefetchNote(targetPath, getTransport()).then(
      (text) => {
        if (destroyed || requestedSourcePath !== targetPath) return;
        source = { status: "ready", text };
        render();
      },
      () => {
        if (destroyed || requestedSourcePath !== targetPath) return;
        requestedSourcePath = null;
        source = { status: "error" };
        render();
      },
    );
  };

  // Escape releases focus held on the frame element back to the chrome.
  disposables.addEventListener(window, "keydown", (event) => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key !== "Escape") return;
    if (currentFrame && document.activeElement === currentFrame) {
      sourceBtn.element.focus();
    }
  });

  startMint();

  return {
    update(next) {
      if (destroyed) return;
      let pathChanged = false;
      if (next.onOpenSystem !== undefined) {
        onOpenSystem = next.onOpenSystem;
      }
      if (next.path !== undefined && next.path !== path) {
        path = next.path;
        pathChanged = true;
        showSource = false;
        source = { status: "idle" };
        requestedSourcePath = null;
        frameVersion += 1;
      }
      if (pathChanged) {
        startMint();
      } else {
        render();
      }
    },
    onShow() {
      if (destroyed || !hidden) return;
      hidden = false;
      shell.removeAttribute("data-widget-hidden");
      if (currentFrame) currentFrame.hidden = false;
      if (pendingRender) render();
    },
    onHide() {
      if (destroyed || hidden) return;
      hidden = true;
      shell.setAttribute("data-widget-hidden", "true");
      if (currentFrame) {
        if (document.activeElement === currentFrame) {
          sourceBtn.element.focus();
        }
        currentFrame.hidden = true;
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      mintEpoch += 1;
      disposables.dispose();
      destroyOpenSystemBtn();
      sourceBtn.destroy();
      reloadBtn.destroy();
      currentFrame = null;
      shell.remove();
    },
  };
}

/**
 * Create a native `BasaltView` instance backed by `mountHtmlWidgetView` for
 * direct mounting through `ViewHost`.
 */
export function createHtmlWidgetBasaltView(options: {
  readonly path?: string;
  readonly onOpenSystem?: (path: string) => void;
  readonly endpoints?: () => EndpointTables;
  readonly transport?: () => DirectTransport;
} = {}): BasaltView {
  let handle: HtmlWidgetHandle | null = null;
  let currentPath = options.path ?? "";

  return {
    type: "html-widget",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      currentPath = readPathFromState(ctx.leaf.state, currentPath);
      handle = mountHtmlWidgetView(containerEl, {
        path: currentPath,
        onOpenSystem: options.onOpenSystem
          ? () => options.onOpenSystem?.(currentPath)
          : undefined,
        endpoints: options.endpoints,
        transport: options.transport,
      });
    },
    updateState(state: unknown): void {
      const nextPath = readPathFromState(state, currentPath);
      if (nextPath !== currentPath) {
        currentPath = nextPath;
        handle?.update({ path: nextPath });
      }
    },
    onShow(): void {
      handle?.onShow();
    },
    onHide(): void {
      handle?.onHide();
    },
    dispose(): void {
      handle?.destroy();
      handle = null;
    },
  };
}
