import { pluginEventBus } from "../lib/pluginEventBus";
import { parsePluginPayload } from "../lib/parsePayload";

export interface PluginViewHostOptions {
  viewId: string;
  title: string;
  pluginId: string;
}

export interface PluginViewHostHandle {
  update(next: Partial<PluginViewHostOptions>): void;
  destroy(): void;
}

/**
 * Native host container for plugin-contributed dock views (ADR-049): listens
 * to the plugin event bus channels and renders the parsed guest payload.
 */
export function mountPluginViewHost(
  host: HTMLElement,
  initial: PluginViewHostOptions,
): PluginViewHostHandle {
  let current: PluginViewHostOptions = { ...initial };
  let data: unknown | null = null;
  let destroyed = false;
  let unsubscribeChannels: Array<() => void> = [];

  const subscribe = (): void => {
    for (const off of unsubscribeChannels) off();
    unsubscribeChannels = [];
    const channel1 = `${current.pluginId}:view:${current.viewId}`;
    const channel2 = `${current.pluginId}:state`;
    const handlePayload = (payload: unknown): void => {
      if (destroyed) return;
      data = parsePluginPayload(payload);
      render();
    };
    unsubscribeChannels.push(
      pluginEventBus.on(channel1, handlePayload),
      pluginEventBus.on(channel2, handlePayload),
    );
  };

  const render = (): void => {
    if (destroyed) return;
    host.className =
      "flex h-full flex-col gap-3 p-4 text-[var(--sat-text-primary)] overflow-y-auto select-none";
    host.replaceChildren();

    const header = document.createElement("div");
    header.className =
      "flex items-center justify-between pb-2 border-b border-[var(--sat-layout-border)]";
    const titleRow = document.createElement("div");
    titleRow.className = "flex items-center gap-2";
    const heading = document.createElement("h2");
    heading.className = "sat-type-body font-semibold";
    heading.textContent = current.title;
    const badge = document.createElement("span");
    badge.setAttribute("data-slot", "badge");
    badge.className =
      "inline-flex items-center gap-1 rounded-full border border-[var(--sat-layout-border)] px-1.5 py-0 sat-type-micro text-[var(--sat-text-muted)]";
    badge.textContent = current.pluginId;
    titleRow.append(heading, badge);
    header.appendChild(titleRow);
    host.appendChild(header);

    if (data !== null) {
      const body = document.createElement("div");
      body.className = "flex flex-col gap-2 sat-type-compact";
      if (typeof data === "string") {
        const paragraph = document.createElement("p");
        paragraph.className =
          "text-[var(--sat-text-secondary)] whitespace-pre-wrap";
        paragraph.textContent = data;
        body.appendChild(paragraph);
      } else if (Array.isArray(data)) {
        const list = document.createElement("ul");
        list.className = "space-y-1";
        data.forEach((item) => {
          const li = document.createElement("li");
          li.className =
            "p-2 rounded bg-[var(--sat-surface-2)] text-[var(--sat-text-primary)] border border-[var(--sat-layout-border)]";
          li.textContent =
            typeof item === "object"
              ? JSON.stringify(item)
              : String(item);
          list.appendChild(li);
        });
        body.appendChild(list);
      } else {
        const pre = document.createElement("pre");
        pre.className =
          "p-2 rounded bg-[var(--sat-surface-2)] sat-type-label font-mono text-[var(--sat-text-primary)] border border-[var(--sat-layout-border)] overflow-x-auto";
        pre.textContent = JSON.stringify(data, null, 2);
        body.appendChild(pre);
      }
      host.appendChild(body);
      return;
    }

    const empty = document.createElement("div");
    empty.className =
      "flex flex-col items-center justify-center h-32 text-center sat-type-compact text-[var(--sat-text-muted)] gap-1";
    const ready = document.createElement("p");
    ready.textContent = "Ready for plugin updates";
    const channel = document.createElement("span");
    channel.className = "sat-type-micro opacity-70";
    channel.textContent = `Channel: ${current.pluginId}:view:${current.viewId}`;
    empty.append(ready, channel);
    host.appendChild(empty);
  };

  subscribe();
  render();

  return {
    update(next) {
      if (destroyed) return;
      const channelsChanged =
        (next.viewId !== undefined && next.viewId !== current.viewId) ||
        (next.pluginId !== undefined && next.pluginId !== current.pluginId);
      current = { ...current, ...next };
      if (channelsChanged) subscribe();
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const off of unsubscribeChannels) off();
      unsubscribeChannels = [];
      host.replaceChildren();
    },
  };
}
