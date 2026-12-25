import type { BasaltView, ViewMountContext } from "@workspace/app-api";
import { convertFileSrc } from "@workspace/platform";
import type { PluginEventBusLike } from "./PluginViewHost";

const REQUEST_EVENT_SUFFIX = ":ui:request";

export interface PluginIframeWorkspaceLike {
  readonly leftSplit: {
    readonly collapsed: boolean;
    collapse(): void;
    expand(): void;
  };
  readonly rightSplit: {
    readonly collapsed: boolean;
    collapse(): void;
    expand(): void;
  };
}

export interface PluginIframeViewOptions {
  readonly leafType: string;
  readonly pluginId: string;
  /** Absolute dir of the plugin's bundled `ui/` renderer. */
  readonly uiDir: string;
  readonly eventBus: PluginEventBusLike;
  readonly getWorkspace?: () => PluginIframeWorkspaceLike | null | undefined;
}

interface IframeMessage {
  kind?: unknown;
  name?: unknown;
  payload?: unknown;
  event?: unknown;
}

interface SerializedKeyEvent {
  key?: unknown;
  code?: unknown;
  ctrlKey?: unknown;
  shiftKey?: unknown;
  altKey?: unknown;
  metaKey?: unknown;
  repeat?: unknown;
}

/** Normalize Windows separators while preserving POSIX root slashes. */
export function normalizePluginUiDir(uiDir: string): string {
  return uiDir.replace(/\\/g, "/").replace(/\/+$/, "");
}

/**
 * Read live `--sat-*` tokens off `:root` for the sandboxed iframe. Resolved
 * values cross the document boundary because CSS variables stay scoped outside
 * into an opaque-origin frame.
 */
export function collectSatTokens(): Record<string, string> {
  const computed = getComputedStyle(document.documentElement);
  const theme: Record<string, string> = {};
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList | null = null;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules ?? [])) {
      if (!(rule instanceof CSSStyleRule)) continue;
      for (const prop of Array.from(rule.style)) {
        if (prop.startsWith("--sat-") && !(prop in theme)) {
          const value = computed.getPropertyValue(prop).trim();
          if (value) theme[prop] = value;
        }
      }
    }
  }

  const coreTokens = [
    "--sat-editor-background",
    "--sat-surface-1",
    "--sat-surface-2",
    "--sat-surface-3",
    "--sat-text-primary",
    "--sat-text-secondary",
    "--sat-text-muted",
    "--sat-accent-primary",
    "--sat-accent-strong",
    "--sat-layout-border",
    "--sat-state-success",
    "--sat-state-warning",
    "--sat-state-danger",
  ];
  for (const token of coreTokens) {
    if (!(token in theme)) {
      const val = computed.getPropertyValue(token).trim();
      if (val) theme[token] = val;
    }
  }

  if (!theme["--sat-editor-background"] && theme["--sat-surface-1"]) {
    theme["--sat-editor-background"] = theme["--sat-surface-1"];
  }

  return theme;
}

function readTabId(state: unknown, fallback: string): string {
  if (state && typeof state === "object") {
    const tabId = (state as { tabId?: unknown }).tabId;
    if (typeof tabId === "string" && tabId.length > 0) return tabId;
  }
  return fallback;
}

/**
 * Native `BasaltView` sandboxed renderer for plugin-bundled leaf UI (ADR-049,
 * ADR-0151).
 *
 * Mounts `<iframe sandbox="allow-scripts">` pointed at `asset://` (no
 * `allow-same-origin`, opaque origin) and bridges events over `postMessage`:
 * - host -> iframe: `{ kind: "basalt:event", name, payload }`,
 *   `{ kind: "basalt:theme", theme }`.
 * - iframe -> host: `{ kind: "basalt:emit", name, payload }`,
 *   `{ kind: "basalt:ready" }`, `{ kind: "basalt:toggle-fullscreen" }`,
 *   `{ kind: "basalt:keydown", event }`.
 *
 * Stays mounted across `onShow`/`onHide` and pane moves; tears down
 * listeners, observer, and iframe element cleanly on `dispose()`.
 */
export function createPluginIframeView(
  options: PluginIframeViewOptions,
): BasaltView {
  const { leafType, pluginId, eventBus } = options;
  let currentUiDir = options.uiDir;
  let iframeEl: HTMLIFrameElement | null = null;
  let unsubTabChannel: (() => void) | null = null;
  let observer: MutationObserver | null = null;
  let currentTabId = "";
  let disposed = false;

  const post = (message: unknown) => {
    iframeEl?.contentWindow?.postMessage(message, "*");
  };

  const relayChannel = (channel: string) =>
    eventBus.on(channel, (payload) => {
      post({ kind: "basalt:event", name: channel, payload });
    });

  const bindTabChannel = (tabId: string) => {
    if (tabId === currentTabId) return;
    unsubTabChannel?.();
    unsubTabChannel = null;
    currentTabId = tabId;
    if (tabId) {
      unsubTabChannel = relayChannel(`${pluginId}:leaf:${tabId}`);
    }
  };

  const toggleFullscreen = () => {
    const workspace = options.getWorkspace?.();
    if (workspace) {
      const anyOpen =
        !workspace.leftSplit.collapsed || !workspace.rightSplit.collapsed;
      if (anyOpen) {
        workspace.leftSplit.collapse();
        workspace.rightSplit.collapse();
      } else {
        workspace.leftSplit.expand();
        workspace.rightSplit.expand();
      }
    }
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  };

  const forwardKeydown = (raw: unknown) => {
    if (!raw || typeof raw !== "object") return;
    const e = raw as SerializedKeyEvent;
    if (typeof e.key !== "string" || typeof e.code !== "string") return;
    const event = new KeyboardEvent("keydown", {
      key: e.key,
      code: e.code,
      ctrlKey: Boolean(e.ctrlKey),
      shiftKey: Boolean(e.shiftKey),
      altKey: Boolean(e.altKey),
      metaKey: Boolean(e.metaKey),
      repeat: Boolean(e.repeat),
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
  };

  return {
    type: leafType,
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      if (disposed) return;

      const iframe = document.createElement("iframe");
      iframe.title = `${pluginId}:${leafType}`;
      iframe.src = convertFileSrc(`${normalizePluginUiDir(currentUiDir)}/index.html`);
      iframe.setAttribute("sandbox", "allow-scripts");
      iframe.setAttribute("data-basalt-plugin-iframe", "");
      iframe.setAttribute("data-plugin-id", pluginId);
      iframe.setAttribute("data-plugin-leaf-type", leafType);
      iframe.className =
        "h-full w-full border-0 bg-[var(--sat-editor-background,var(--sat-surface-1))]";

      ctx.disposables.addEventListener(iframe, "load", () => {
        iframe.contentWindow?.focus();
      });

      containerEl.replaceChildren(iframe);
      iframeEl = iframe;

      ctx.disposables.add(relayChannel(`${pluginId}:leaf:${leafType}`));
      ctx.disposables.add(relayChannel(`${pluginId}:state`));
      bindTabChannel(readTabId(ctx.leaf.state, ctx.leaf.id));
      ctx.disposables.add(() => {
        unsubTabChannel?.();
        unsubTabChannel = null;
      });

      const onMessage = (ev: Event) => {
        if (disposed) return;
        const messageEvent = ev as MessageEvent;
        const targetWindow = iframeEl?.contentWindow;
        if (!targetWindow || messageEvent.source !== targetWindow) return;
        if (!messageEvent.data || typeof messageEvent.data !== "object") return;
        const msg = messageEvent.data as IframeMessage;
        if (msg.kind === "basalt:emit" && typeof msg.name === "string") {
          eventBus.emit(msg.name, msg.payload ?? "");
        } else if (msg.kind === "basalt:ready") {
          post({ kind: "basalt:theme", theme: collectSatTokens() });
          eventBus.emit(`${pluginId}${REQUEST_EVENT_SUFFIX}`, "");
        } else if (msg.kind === "basalt:toggle-fullscreen") {
          toggleFullscreen();
        } else if (msg.kind === "basalt:keydown") {
          forwardKeydown(msg.event);
        }
      };
      ctx.disposables.addEventListener(window, "message", onMessage);

      observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === "attributes" && m.attributeName === "data-theme") {
            post({ kind: "basalt:theme", theme: collectSatTokens() });
          }
        }
      });
      observer.observe(document.documentElement, { attributes: true });
      ctx.disposables.add(() => {
        observer?.disconnect();
        observer = null;
      });
    },
    updateState(state: unknown): void {
      if (disposed) return;
      const nextTabId = readTabId(state, "");
      if (nextTabId) bindTabChannel(nextTabId);
      if (state && typeof state === "object") {
        const nextUiDir = (state as { uiDir?: unknown }).uiDir;
        if (
          typeof nextUiDir === "string" &&
          nextUiDir.length > 0 &&
          nextUiDir !== currentUiDir
        ) {
          currentUiDir = nextUiDir;
          if (iframeEl) {
            iframeEl.src = convertFileSrc(
              `${normalizePluginUiDir(currentUiDir)}/index.html`,
            );
          }
        }
      }
    },
    onShow(): void {
      if (iframeEl) iframeEl.dataset.viewVisible = "true";
    },
    onHide(): void {
      if (iframeEl) iframeEl.dataset.viewVisible = "false";
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      observer?.disconnect();
      observer = null;
      unsubTabChannel?.();
      unsubTabChannel = null;
      iframeEl?.remove();
      iframeEl = null;
    },
  };
}
