import type { BasaltView, ViewMountContext } from "@workspace/app-api";

export interface PluginEventBusLike {
  on(eventName: string, handler: (payload: unknown) => void): () => void;
  emit(eventName: string, payload: unknown): void;
}

export interface PluginDockViewOptions {
  readonly viewId: string;
  readonly title: string;
  readonly pluginId: string;
  readonly eventBus: Pick<PluginEventBusLike, "on">;
  readonly parsePayload?: (payload: unknown) => unknown;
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
 * Shared DOM renderer for parsed plugin event payloads used by native dock
 * views and generic leaf hosts. Clears previous nodes before painting the
 * latest value so live updates leave no stale elements behind.
 */
export function renderPluginPayload(
  container: HTMLElement,
  data: unknown,
  emptyContent?: () => HTMLElement,
): void {
  container.replaceChildren();
  if (data === null) {
    if (emptyContent) container.appendChild(emptyContent());
    return;
  }

  const body = document.createElement("div");
  body.className = "flex flex-col gap-2 sat-type-compact";

  if (typeof data === "string") {
    const paragraph = document.createElement("p");
    paragraph.className =
      "text-[var(--sat-text-secondary)] whitespace-pre-wrap font-mono";
    paragraph.textContent = data;
    body.appendChild(paragraph);
  } else if (Array.isArray(data)) {
    const list = document.createElement("ul");
    list.className = "space-y-1";
    for (const item of data) {
      const li = document.createElement("li");
      li.className =
        "p-2 rounded bg-[var(--sat-surface-2)] text-[var(--sat-text-primary)] border border-[var(--sat-layout-border)]";
      li.textContent =
        typeof item === "object" && item !== null
          ? JSON.stringify(item)
          : String(item);
      list.appendChild(li);
    }
    body.appendChild(list);
  } else {
    const pre = document.createElement("pre");
    pre.className =
      "p-3 rounded bg-[var(--sat-surface-2)] sat-type-label font-mono text-[var(--sat-text-primary)] border border-[var(--sat-layout-border)] overflow-x-auto";
    pre.textContent = JSON.stringify(data, null, 2);
    body.appendChild(pre);
  }

  container.appendChild(body);
}

/**
 * Native `BasaltView` host for plugin-contributed dock views (ADR-049,
 * ADR-0151). Subscribes to `${pluginId}:view:${viewId}` and `${pluginId}:state`
 * inside `ctx.disposables` and tears down listeners and DOM on `dispose()`.
 */
export function createPluginDockView(options: PluginDockViewOptions): BasaltView {
  const { viewId, title, pluginId, eventBus } = options;
  const parsePayload = options.parsePayload ?? defaultParsePayload;

  let rootEl: HTMLDivElement | null = null;
  let bodyEl: HTMLDivElement | null = null;
  let titleEl: HTMLHeadingElement | null = null;
  let data: unknown = null;
  let disposed = false;

  const createEmpty = (): HTMLElement => {
    const empty = document.createElement("div");
    empty.className =
      "flex flex-col items-center justify-center h-32 text-center sat-type-compact text-[var(--sat-text-muted)] gap-1";
    const heading = document.createElement("p");
    heading.textContent = "Ready for plugin updates";
    const channel = document.createElement("span");
    channel.className = "sat-type-micro opacity-70";
    channel.textContent = `Channel: ${pluginId}:view:${viewId}`;
    empty.append(heading, channel);
    return empty;
  };

  const render = () => {
    if (!bodyEl || disposed) return;
    renderPluginPayload(bodyEl, data, createEmpty);
  };

  return {
    type: viewId,
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      if (disposed) return;

      const root = document.createElement("div");
      root.setAttribute("data-basalt-plugin-view", "");
      root.setAttribute("data-plugin-id", pluginId);
      root.setAttribute("data-plugin-view-id", viewId);
      root.className =
        "flex h-full flex-col gap-3 p-4 text-[var(--sat-text-primary)] overflow-y-auto select-none";

      const header = document.createElement("div");
      header.className =
        "flex items-center justify-between pb-2 border-b border-[var(--sat-layout-border)]";

      const titleRow = document.createElement("div");
      titleRow.className = "flex items-center gap-2";

      const heading = document.createElement("h2");
      heading.className = "sat-type-body font-semibold";
      heading.textContent = title;

      const badge = document.createElement("span");
      badge.className =
        "inline-flex items-center rounded border border-[var(--sat-layout-border)] sat-type-micro text-[var(--sat-text-muted)] px-1.5 py-0";
      badge.textContent = pluginId;

      titleRow.append(heading, badge);
      header.appendChild(titleRow);

      const body = document.createElement("div");
      body.className = "min-h-0 flex-1";
      root.append(header, body);

      containerEl.replaceChildren(root);
      rootEl = root;
      bodyEl = body;
      titleEl = heading;
      render();

      const handlePayload = (payload: unknown) => {
        if (disposed) return;
        data = parsePayload(payload);
        render();
      };

      ctx.disposables.add(eventBus.on(`${pluginId}:view:${viewId}`, handlePayload));
      ctx.disposables.add(eventBus.on(`${pluginId}:state`, handlePayload));
    },
    updateState(state: unknown): void {
      if (disposed || !titleEl || !state || typeof state !== "object") return;
      const nextTitle = (state as { title?: unknown }).title;
      if (typeof nextTitle === "string" && nextTitle.length > 0) {
        titleEl.textContent = nextTitle;
      }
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
      rootEl?.remove();
      rootEl = null;
      bodyEl = null;
      titleEl = null;
      data = null;
    },
  };
}
