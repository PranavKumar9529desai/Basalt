import type { LeafProps } from "@workspace/views";
import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import type { PluginEventMessage } from "../features/plugins/types";
import { ensureMediaServerUrl, isLinux, mediaUrlFor } from "./mediaServer";
import { pluginEventBus } from "./pluginEventBus";

export interface PluginIframeLeafProps extends LeafProps {
  leafType: string;
  pluginId: string;
  /** Absolute dir of the plugin's bundled `ui/` renderer. */
  uiDir: string;
}

const REQUEST_EVENT_SUFFIX = ":ui:request";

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
export function PluginIframeLeaf({ tab, leafType, pluginId, uiDir }: PluginIframeLeafProps) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [entryUrl, setEntryUrl] = useState<string | null>(null);

  useEffect(() => {
    // Linux WebKitGTK has no `asset://` handler (same reason embeds use the
    // loopback media server); other platforms use `convertFileSrc` directly.
    if (isLinux()) {
      void ensureMediaServerUrl().then(() => {
        // The media server only serves vault-relative paths; strip the
        // plugin dir (`<vault>/.basalt/plugins/<id>`) to its vault tail.
        const marker = "/.basalt/plugins/";
        const idx = uiDir.indexOf(marker);
        const rel = idx >= 0 ? uiDir.slice(idx + 1) : null;
        setEntryUrl(
          rel ? mediaUrlFor(`${rel}/index.html`) : convertFileSrc(`${uiDir}/index.html`),
        );
      });
    } else {
      setEntryUrl(convertFileSrc(`${uiDir}/index.html`));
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
    const unlistenTauri = listen<PluginEventMessage>("plugin://event", (event) => {
      if (event.payload.pluginId !== pluginId) return;
      if (!channels.includes(event.payload.name)) return;
      // Mirror into the local bus (devtools / co-mounted hosts) and the frame.
      pluginEventBus.emitLocal(event.payload.name, event.payload.payload);
      post({ kind: "basalt:event", name: event.payload.name, payload: event.payload.payload });
    })
      .then((unlisten) => unlisten)
      .catch(() => () => {});

    // Iframe → host: guest-bound emits ride the existing webview→host bridge.
    const onMessage = (ev: MessageEvent) => {
      if (ev.source !== frame()) return;
      const msg = ev.data as { kind?: string; name?: string; payload?: unknown };
      if (msg?.kind === "basalt:emit" && typeof msg.name === "string") {
        pluginEventBus.emit(msg.name, msg.payload ?? "");
      } else if (msg?.kind === "basalt:ready") {
        pluginEventBus.emit(`${pluginId}${REQUEST_EVENT_SUFFIX}`, "");
      }
    };
    window.addEventListener("message", onMessage);

    let cleanup: (() => void) | null = null;
    void unlistenTauri.then((unlisten) => {
      cleanup = unlisten;
    });
    return () => {
      window.removeEventListener("message", onMessage);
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
      className="h-full w-full border-0 bg-[var(--sat-surface-1)]"
    />
  );
}

