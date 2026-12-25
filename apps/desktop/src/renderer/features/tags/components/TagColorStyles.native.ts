/**
 * Native stylesheet owner for colored tags (ADR-0149 / ADR-0151).
 * One `<style>` element follows the vault-scoped `tagRecords` snapshot and
 * reloads only after a vault reset (which clears the snapshot first), so
 * surfaces using `[data-tag-key]` pick up colors without per-surface logic.
 */
import { expectSuccess } from "@workspace/platform";
import type { TagCountsAppLike, TagRecord } from "../types";

/** Must match the Rust write-time whitelist: hex literal or `--sat-*` token. */
const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|var\(--sat-[a-z0-9-]+\))$/;

export interface TagColorStylesHandle {
  readonly element: HTMLStyleElement;
  update(app?: TagCountsAppLike | null): void;
  destroy(): void;
}

function buildRules(records: Record<string, TagRecord>): string {
  return Object.values(records)
    .filter((record) => record.color && SAFE_COLOR.test(record.color))
    .map((record) => {
      // Newlines would end the declaration and let the rest parse as rules.
      const key = record.key
        .replace(/[\r\n]/g, "")
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"');
      const color = record.color;
      return `[data-tag-key="${key}"]{--sat-tag-color:${color};--sat-tag-bg:color-mix(in oklch, ${color} 16%, transparent);--sat-tag-hover-bg:color-mix(in oklch, ${color} 26%, transparent);}`;
    })
    .join("");
}

export function mountTagColorStyles(
  containerEl: HTMLElement,
  initialApp?: TagCountsAppLike | null,
): TagColorStylesHandle {
  const styleEl = document.createElement("style");
  containerEl.appendChild(styleEl);

  let app: TagCountsAppLike | null | undefined = initialApp;
  let service = app?.tagRecords ?? null;
  let records: Record<string, TagRecord> = service?.getSnapshot() ?? {};
  let unsubscribers: Array<() => void> = [];
  let disposed = false;

  const renderStyles = (): void => {
    if (disposed) return;
    const next = buildRules(records);
    if (styleEl.textContent !== next) styleEl.textContent = next;
  };

  const reload = (): void => {
    const currentApp = app;
    const currentService = service;
    if (!currentApp || !currentService) return;
    void currentService.load(() =>
      currentApp.endpoints.queries.get_tag_records().then(expectSuccess),
    );
  };

  const detach = (): void => {
    for (const off of unsubscribers) off();
    unsubscribers = [];
  };

  const attach = (): void => {
    detach();
    service = app?.tagRecords ?? null;
    records = service?.getSnapshot() ?? {};
    renderStyles();
    if (!app || !service) return;
    const currentApp = app;
    const currentService = service;
    unsubscribers.push(
      currentService.subscribe(() => {
        if (disposed) return;
        records = currentService.getSnapshot();
        renderStyles();
      }),
      currentApp.events.on("vault:reset", () => {
        if (disposed) return;
        currentService.reset();
        reload();
      }),
    );
    reload();
  };

  attach();

  return {
    element: styleEl,
    update(nextApp) {
      if (disposed) return;
      app = nextApp;
      attach();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      detach();
      styleEl.remove();
    },
  };
}
