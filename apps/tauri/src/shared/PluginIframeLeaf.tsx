import type { ViewProps } from "@workspace/views";
import { normalizePath } from "@workspace/ui";
import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import type { PluginEventMessage } from "../features/plugins/types";
import { useTabsStore } from "../features/tabs";
import { ensureMediaServerUrl, isLinux, mediaUrlForMemo } from "./mediaServer";
import { pluginEventBus } from "./pluginEventBus";

export interface PluginIframeLeafProps extends ViewProps {
  leafType: string;
  pluginId: string;
  /** Absolute dir of the plugin's bundled `ui/` renderer. */
  uiDir: string;
}

const REQUEST_EVENT_SUFFIX = ":ui:request";

/// Read live `--sat-*` tokens off `:root` for the iframe. Resolved values
/// (not `var()` refs) cross the document boundary — CSS variables don't
/// inherit into the sandboxed frame, so values are pushed, not shared.
function collectSatTokens(): Record<string, string> {
  const computed = getComputedStyle(document.documentElement);
  const theme: Record<string, string> = {};
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList | null = null;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // cross-origin sheet — no token names to harvest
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

  // Ensure key foundational tokens are always resolved
  const coreTokens = [
    "--sat-editor-background",
    "--sat-surface-1",
    "--sat-surface-2",
    "--sat-surface-3",
    "--sat-text-primary",
    "--sat-text-secondary",
    "--sat-text-muted",
    "--sat-accent-primary",
    "--sat-accent-hover",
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

/**
 * PluginIframeLeaf — sandboxed renderer for plugin-bundled leaf UI (Obsidian
 * `ItemView` parity, VS Code webview model).
 *
 * The plugin ships a self-contained `ui/` dir (`index.html` entry, hashed
 * assets, zero app imports). This host mounts it in a sandboxed iframe and
 * bridges the two worlds over `postMessage`:
 *
 * - host→iframe: `{ kind: "basalt:event", name, payload }` for every
 *   `plugin://event` on the leaf channels, `{ kind: "basalt:theme", theme }`
 *   on theme change.
 * - iframe→host: `{ kind: "basalt:emit", name, payload }` → forwarded through
 *   `dispatch_plugin_event` to the guest; `{ kind: "basalt:ready" }` →
 *   triggers the initial snapshot request.
 *
 * `sandbox="allow-scripts"` blocks same-origin DOM access, forms, popups, and
 * top navigation by default. The iframe loads over Tauri's `asset://`
 * protocol (already scoped `**` in `tauri.conf.json`), so no dev server or
 * localhost port is needed and CSP stays intact.
 */
export function PluginIframeLeaf({
  tab,
  leafType,
  pluginId,
  uiDir,
}: PluginIframeLeafProps) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [entryUrl, setEntryUrl] = useState<string | null>(null);

  useEffect(() => {
    // Normalizing converts Windows backslashes so marker search and file URLs are uniform
    const normalizedDir = normalizePath(uiDir);

    // Linux WebKitGTK has no `asset://` handler (same reason embeds use the
    // loopback media server); other platforms use `convertFileSrc` directly.
    if (isLinux()) {
      void ensureMediaServerUrl().then(() => {
        // The media server only serves vault-relative paths; strip the
        // plugin dir (`<vault>/.basalt/plugins/<id>`) to its vault tail.
        const marker = "/.basalt/plugins/";
        const idx = `/${normalizedDir}`.indexOf(marker);
        const rel = idx >= 0 ? normalizedDir.slice(idx) : null;
        setEntryUrl(
          rel
            ? mediaUrlForMemo(`${rel}/index.html`)
            : convertFileSrc(`${normalizedDir}/index.html`),
        );
      });
    } else {
      setEntryUrl(convertFileSrc(`${normalizedDir}/index.html`));
    }
  }, [uiDir]);
  useEffect(() => {
    const frame = () => frameRef.current?.contentWindow;
    const post = (message: unknown) => frame()?.postMessage(message, "*");

    // Host → iframe: snapshot/event relay on the same three channels the
    // generic JSON host listens on.
    const channels = [
      `${pluginId}:leaf:${leafType}`,
      `${pluginId}:leaf:${tab.id}`,
      `${pluginId}:state`,
    ];
    const unlistenTauri = listen<PluginEventMessage>(
      "plugin://event",
      (event) => {
        if (event.payload.pluginId !== pluginId) return;
        if (!channels.includes(event.payload.name)) return;
        // Mirror into the local bus (devtools / co-mounted hosts) and the frame.
        pluginEventBus.emitLocal(event.payload.name, event.payload.payload);
        post({
          kind: "basalt:event",
          name: event.payload.name,
          payload: event.payload.payload,
        });
      },
    )
      .then((unlisten) => unlisten)
      .catch(() => () => {});

    // Iframe → host: guest-bound emits ride the existing webview→host bridge.
    const onMessage = (ev: MessageEvent) => {
      if (ev.source !== frame()) return;
      const msg = ev.data as {
        kind?: string;
        name?: string;
        payload?: unknown;
        event?: unknown;
      };
      if (msg?.kind === "basalt:emit" && typeof msg.name === "string") {
        pluginEventBus.emit(msg.name, msg.payload ?? "");
      } else if (msg?.kind === "basalt:ready") {
        post({ kind: "basalt:theme", theme: collectSatTokens() });
        pluginEventBus.emit(`${pluginId}${REQUEST_EVENT_SUFFIX}`, "");
      } else if (msg?.kind === "basalt:toggle-fullscreen") {
        const store = useTabsStore.getState();
        const leftCollapsed = store.docks.left?.collapsed ?? false;
        const rightCollapsed = store.docks.right?.collapsed ?? false;
        // Distraction-free: collapse both sidebars when entering fullscreen, restore on exit
        if (!leftCollapsed || !rightCollapsed) {
          store.dockSetCollapsed("left", true);
          store.dockSetCollapsed("right", true);
        } else {
          store.dockSetCollapsed("left", false);
          store.dockSetCollapsed("right", false);
        }
        if (!document.fullscreenElement) {
          void document.documentElement.requestFullscreen().catch(() => {});
        } else {
          void document.exitFullscreen().catch(() => {});
        }
      } else if (msg?.kind === "basalt:keydown" && msg.event) {
        const e = msg.event as {
          key: string;
          code: string;
          ctrlKey: boolean;
          shiftKey: boolean;
          altKey: boolean;
          metaKey: boolean;
          repeat?: boolean;
        };
        const event = new KeyboardEvent("keydown", {
          key: e.key,
          code: e.code,
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          metaKey: e.metaKey,
          repeat: e.repeat ?? false,
          bubbles: true,
          cancelable: true,
        });
        window.dispatchEvent(event);
      }
    };
    window.addEventListener("message", onMessage);

    // Theme change: re-post tokens whenever the host theme flips
    // (ThemeProvider swaps `data-theme`; tokens resolve live off `:root`).
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "attributes" && m.attributeName === "data-theme") {
          post({ kind: "basalt:theme", theme: collectSatTokens() });
        }
      }
    });
    observer.observe(document.documentElement, { attributes: true });

    let cleanup: (() => void) | null = null;
    void unlistenTauri.then((unlisten) => {
      cleanup = unlisten;
    });
    return () => {
      window.removeEventListener("message", onMessage);
      observer.disconnect();
      cleanup?.();
    };
  }, [pluginId, leafType, tab.id]);

  if (!entryUrl) return null;
  return (
    <iframe
      ref={frameRef}
      title={`${pluginId}:${leafType}`}
      src={entryUrl}
      sandbox="allow-scripts"
      className="h-full w-full border-0 bg-[var(--sat-editor-background,var(--sat-surface-1))]"
      onLoad={() => {
        frameRef.current?.contentWindow?.focus();
      }}
    />
  );
}
