import type { BasaltView, ViewMountContext } from "@workspace/app-api";
import { basename, classifyMediaExtension, extensionOf } from "@workspace/ui";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  mountHtmlWidgetView,
  type HtmlWidgetHandle,
} from "./htmlWidgetView";

export interface AssetLightboxItem {
  readonly url: string;
  readonly target: string;
  readonly title: string;
}

export interface MountAssetViewOptions {
  path: string;
  resolveAssetUrl?: (path: string) => string | null | undefined;
  openInSystem?: (path: string) => void;
  openLightbox?: (
    items: readonly AssetLightboxItem[],
    index: number,
  ) => void;
}

export interface AssetViewHandle {
  readonly element: HTMLElement;
  update(next: Partial<MountAssetViewOptions>): void;
  onShow(): void;
  onHide(): void;
  destroy(): void;
}

const FALLBACK_BUTTON_CLASS =
  "inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]";

function readPathFromState(state: unknown, fallback: string): string {
  if (state && typeof state === "object") {
    const value = (state as { path?: unknown }).path;
    if (typeof value === "string" && value.length > 0) return value;
  }
  return fallback;
}

/** Mount the native asset pane viewer into `containerEl`. */
export function mountAssetView(
  containerEl: HTMLElement,
  initial: MountAssetViewOptions,
): AssetViewHandle {
  let current: MountAssetViewOptions = { ...initial };
  let destroyed = false;
  let failed = false;
  let htmlWidget: HtmlWidgetHandle | null = null;
  let controls: Array<{ destroy(): void }> = [];

  const root = document.createElement("div");
  root.className = "h-full w-full";
  containerEl.replaceChildren(root);

  const clearControls = (): void => {
    for (const control of controls) control.destroy();
    controls = [];
  };

  const openSystemCallback = (): (() => void) | undefined => {
    if (!current.openInSystem) return undefined;
    return () => {
      if (!destroyed) current.openInSystem?.(current.path);
    };
  };

  const renderFallback = (name: string): void => {
    const wrap = document.createElement("div");
    wrap.className =
      "flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center";
    const message = document.createElement("span");
    message.className = "sat-type-compact text-[var(--sat-text-muted)]";
    message.textContent = failed
      ? `Could not load ${name}`
      : `No in-app preview for ${name}`;
    wrap.appendChild(message);
    const onOpenSystem = openSystemCallback();
    if (onOpenSystem) {
      const btn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
        type: "button",
        className: FALLBACK_BUTTON_CLASS,
        onClick: onOpenSystem,
      });
      btn.element.textContent = "Open in system app";
      controls.push(btn);
      wrap.appendChild(btn.element);
    }
    root.replaceChildren(wrap);
  };

  const render = (): void => {
    if (destroyed) return;
    clearControls();
    const ext = extensionOf(current.path);
    const name = basename(current.path);

    if (ext === "html") {
      htmlWidget?.destroy();
      htmlWidget = mountHtmlWidgetView(root, {
        path: current.path,
        onOpenSystem: openSystemCallback(),
      });
      return;
    }

    htmlWidget?.destroy();
    htmlWidget = null;

    const kind = classifyMediaExtension(ext);
    const url = current.resolveAssetUrl?.(current.path) ?? null;
    const renderable =
      kind === "image" ||
      kind === "audio" ||
      kind === "video" ||
      kind === "pdf";
    if (!url || !renderable || failed) {
      renderFallback(name);
      return;
    }

    const failedHandler = (): void => {
      if (destroyed) return;
      failed = true;
      render();
    };

    const wrap = document.createElement("div");
    wrap.className =
      "flex h-full w-full items-center justify-center overflow-auto bg-[var(--sat-surface-1)] p-4";

    if (kind === "image") {
      const img = document.createElement("img");
      img.setAttribute("src", url);
      img.setAttribute("alt", name);
      img.addEventListener("error", failedHandler);
      if (current.openLightbox) {
        const openLightbox = (): void => {
          if (destroyed) return;
          current.openLightbox?.(
            [{ url, target: current.path, title: name }],
            0,
          );
        };
        const btn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
          type: "button",
          ariaLabel: "Open image in fullscreen",
          className: "contents",
          onClick: openLightbox,
        });
        img.className =
          "max-h-full max-w-full object-contain cursor-zoom-in hover:opacity-95 transition-opacity";
        btn.element.appendChild(img);
        controls.push(btn);
        wrap.appendChild(btn.element);
      } else {
        img.className = "max-h-full max-w-full object-contain";
        wrap.appendChild(img);
      }
    } else if (kind === "pdf") {
      const frame = document.createElement("iframe");
      frame.className =
        "h-full w-full border-0 bg-[var(--sat-surface-1)]";
      frame.setAttribute("src", url);
      frame.setAttribute("title", name);
      wrap.appendChild(frame);
    } else if (kind === "audio") {
      const audio = document.createElement("audio");
      audio.controls = true;
      audio.setAttribute("src", url);
      audio.addEventListener("error", failedHandler);
      wrap.appendChild(audio);
    } else {
      const video = document.createElement("video");
      video.controls = true;
      video.setAttribute("src", url);
      video.className = "max-h-full max-w-full";
      video.addEventListener("error", failedHandler);
      wrap.appendChild(video);
    }

    root.replaceChildren(wrap);
  };

  render();

  return {
    element: root,
    update(next) {
      if (destroyed) return;
      if (next.path !== undefined && next.path !== current.path) failed = false;
      current = { ...current, ...next };
      render();
    },
    onShow() {
      if (destroyed) return;
      htmlWidget?.onShow();
    },
    onHide() {
      if (destroyed) return;
      for (const media of root.querySelectorAll("video, audio")) {
        const el = media as HTMLMediaElement;
        if (!el.paused) el.pause();
      }
      htmlWidget?.onHide();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearControls();
      htmlWidget?.destroy();
      htmlWidget = null;
      root.remove();
    },
  };
}

export interface CreateAssetViewBasaltViewOptions {
  resolveAssetUrl?: (path: string) => string | null | undefined;
  openInSystem?: (path: string) => void;
  openLightbox?: (
    items: readonly AssetLightboxItem[],
    index: number,
  ) => void;
}

/** Create a native `BasaltView` for the `"asset"` pane leaf. */
export function createAssetViewBasaltView(
  options: CreateAssetViewBasaltViewOptions = {},
): BasaltView {
  let handle: AssetViewHandle | null = null;
  let currentPath = "";

  return {
    type: "asset",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      currentPath = readPathFromState(ctx.leaf.state, currentPath);
      handle = mountAssetView(containerEl, {
        path: currentPath,
        resolveAssetUrl: options.resolveAssetUrl,
        openInSystem: options.openInSystem,
        openLightbox: options.openLightbox,
      });
    },
    updateState(state: unknown): void {
      const nextPath = readPathFromState(state, currentPath);
      if (nextPath === currentPath) return;
      currentPath = nextPath;
      handle?.update({ path: nextPath });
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
