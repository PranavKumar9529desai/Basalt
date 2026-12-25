import type { BasaltView, ViewMountContext } from "@workspace/app-api";
import { renderPluginPayload, type PluginEventBusLike } from "./PluginViewHost";

export interface PluginLeafViewOptions {
  readonly leafType: string;
  readonly pluginId: string;
  readonly eventBus: Pick<PluginEventBusLike, "on">;
  readonly parsePayload?: (payload: unknown) => unknown;
}

function readStringField(state: Record<string, unknown>, key: string): string {
  const value = state[key];
  return typeof value === "string" ? value : "";
}

function defaultParsePayload(payload: unknown): unknown {
  if (typeof payload === "string") {
    try {
      return JSON.parse(payload);
    } catch {
      return payload;
    }
  }
  return payload;
}

/**
 * Native `BasaltView` container rendering main-workspace custom plugin leaves
 * (ADR-049, ADR-0151). Listens on `${pluginId}:leaf:${leafType}`,
 * `${pluginId}:leaf:${tabId}`, and `${pluginId}:state` and cleans up on
 * `dispose()`.
 */
export function createPluginLeafView(options: PluginLeafViewOptions): BasaltView {
  const { leafType, pluginId, eventBus } = options;
  const parsePayload = options.parsePayload ?? defaultParsePayload;

  let rootEl: HTMLDivElement | null = null;
  let titleEl: HTMLSpanElement | null = null;
  let bodyEl: HTMLDivElement | null = null;
  let unsubTabChannel: (() => void) | null = null;
  let currentTabId = "";
  let currentPath = "";
  let data: unknown = null;
  let disposed = false;

  const createEmpty = (): HTMLElement => {
    const empty = document.createElement("div");
    empty.className =
      "flex flex-col items-center justify-center h-full text-center sat-type-compact text-[var(--sat-text-muted)] gap-2";
    const heading = document.createElement("p");
    heading.className = "font-medium text-[var(--sat-text-secondary)]";
    heading.textContent = "Dynamic Leaf Container";
    const target = document.createElement("span");
    target.className = "sat-type-label opacity-70";
    target.textContent = `Target: ${currentPath}`;
    const channel = document.createElement("span");
    channel.className = "sat-type-micro opacity-60";
    channel.textContent = `Channel: ${pluginId}:leaf:${leafType}`;
    empty.append(heading, target, channel);
    return empty;
  };

  const render = () => {
    if (!bodyEl || disposed) return;
    renderPluginPayload(bodyEl, data, createEmpty);
  };

  const handlePayload = (payload: unknown) => {
    if (disposed) return;
    data = parsePayload(payload);
    render();
  };

  const bindTabChannel = (tabId: string) => {
    if (tabId === currentTabId) return;
    unsubTabChannel?.();
    unsubTabChannel = null;
    currentTabId = tabId;
    if (tabId) {
      unsubTabChannel = eventBus.on(`${pluginId}:leaf:${tabId}`, handlePayload);
    }
  };

  const syncHeader = (state: Record<string, unknown>) => {
    currentPath = readStringField(state, "path");
    const nextTitle = readStringField(state, "title") || currentPath || leafType;
    if (titleEl) titleEl.textContent = nextTitle;
  };

  return {
    type: leafType,
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      if (disposed) return;

      const root = document.createElement("div");
      root.setAttribute("data-basalt-plugin-leaf", "");
      root.setAttribute("data-plugin-id", pluginId);
      root.setAttribute("data-plugin-leaf-type", leafType);
      root.className =
        "flex h-full w-full flex-col bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] select-none overflow-hidden";

      const header = document.createElement("div");
      header.className =
        "flex items-center justify-between px-4 py-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]";

      const left = document.createElement("div");
      left.className = "flex items-center gap-2";

      const heading = document.createElement("span");
      heading.className = "sat-type-compact font-medium text-[var(--sat-text-primary)]";

      const typeBadge = document.createElement("span");
      typeBadge.className =
        "inline-flex items-center rounded border border-[var(--sat-layout-border)] sat-type-micro text-[var(--sat-text-muted)] px-1.5 py-0";
      typeBadge.textContent = leafType;

      const pluginBadge = document.createElement("span");
      pluginBadge.className =
        "inline-flex items-center rounded bg-[var(--sat-surface-3)] sat-type-micro text-[var(--sat-text-secondary)] px-1.5 py-0";
      pluginBadge.textContent = pluginId;

      left.append(heading, typeBadge, pluginBadge);

      const leafLabel = document.createElement("span");
      leafLabel.className = "sat-type-micro text-[var(--sat-text-muted)]";
      leafLabel.textContent = `Leaf ${ctx.leaf.id}`;

      header.append(left, leafLabel);

      const body = document.createElement("div");
      body.className = "flex-1 p-4 overflow-auto";

      root.append(header, body);
      containerEl.replaceChildren(root);

      rootEl = root;
      titleEl = heading;
      bodyEl = body;

      const state = ctx.leaf.state ?? {};
      syncHeader(state);
      render();

      ctx.disposables.add(eventBus.on(`${pluginId}:leaf:${leafType}`, handlePayload));
      ctx.disposables.add(eventBus.on(`${pluginId}:state`, handlePayload));
      bindTabChannel(readStringField(state, "tabId") || ctx.leaf.id);
      ctx.disposables.add(() => {
        unsubTabChannel?.();
        unsubTabChannel = null;
      });
    },
    updateState(state: unknown): void {
      if (disposed || !state || typeof state !== "object") return;
      const record = state as Record<string, unknown>;
      syncHeader(record);
      const nextTabId = readStringField(record, "tabId");
      if (nextTabId) bindTabChannel(nextTabId);
      if (data === null) render();
    },
    onShow(): void {
      if (rootEl) rootEl.dataset.viewVisible = "true";
    },
    onHide(): void {
      if (rootEl) rootEl.dataset.viewVisible = "false";
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      unsubTabChannel?.();
      unsubTabChannel = null;
      rootEl?.remove();
      rootEl = null;
      titleEl = null;
      bodyEl = null;
      data = null;
    },
  };
}
