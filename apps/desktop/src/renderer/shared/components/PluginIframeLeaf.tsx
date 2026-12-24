import type { ViewProps } from "@workspace/views/contracts";
import { DisposableStore } from "@workspace/utils/pure";
import { convertFileSrc } from "@workspace/platform";
import { useEffect, useRef, useState } from "react";
import { getAppRuntime } from "../actions/appRuntimeRef";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts that must stay out of the boot graph
import { pluginEventBus } from "../../features/plugins/lib/pluginEventBus";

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
 * top navigation by default. The iframe loads over the host's `asset://`
 * protocol (registered in `apps/desktop/src/main/protocol.ts`), so no dev
 * server or localhost port is needed and CSP stays intact.
 */
export function PluginIframeLeaf({
  tab,
  leafType,
  pluginId,
  uiDir,
}: PluginIframeLeafProps) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [disposables] = useState(() => new DisposableStore());
  const [entryUrl, setEntryUrl] = useState<string | null>(null);

  useEffect(() => () => disposables.dispose(), [disposables]);
  useEffect(() => {
    // Normalize Windows backslashes while preserving POSIX root slashes
    const normalizedDir = uiDir.replace(/\\/g, "/").replace(/\/+$/, "");
    setEntryUrl(convertFileSrc(`${normalizedDir}/index.html`));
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
    for (const channel of channels) {
      disposables.add(
        pluginEventBus.on(channel, (payload) => {
          post({
            kind: "basalt:event",
            name: channel,
            payload,
          });
        }),
      );
    }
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
        const workspace = getAppRuntime()?.workspace;
        if (workspace) {
          const leftCollapsed = workspace.leftSplit.collapsed;
          const rightCollapsed = workspace.rightSplit.collapsed;
          // Distraction-free: collapse both sidebars when entering fullscreen, restore on exit
          if (!leftCollapsed || !rightCollapsed) {
            workspace.leftSplit.collapse();
            workspace.rightSplit.collapse();
          } else {
            workspace.leftSplit.expand();
            workspace.rightSplit.expand();
          }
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
    disposables.addEventListener(window, "message", onMessage);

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
    disposables.add(() => observer.disconnect());
  }, [pluginId, leafType, tab.id, disposables]);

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
