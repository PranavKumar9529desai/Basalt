/**
 * Native imperative DOM StatusBar controller (ADR-0149 / ADR-0151).
 *
 * Floating Obsidian-style status pill backed by vanilla button/tooltip
 * primitives, direct hub subscriptions (`app.vault`, `app.plugins`,
 * `app.events`), editor status counts, and settings store pills.
 */
import type { CommandService } from "@workspace/commands/pure";
import { sashBorder } from "@workspace/ui/components/sash";
import {
  mountVanillaButton,
  mountVanillaTooltip,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { afterPaint } from "@workspace/ui/lib/afterPaint";
import type { PluginStatusBarRegistration } from "../features/plugins/types";
import { getAppRuntime } from "../shared/actions/appRuntimeRef";
import type { App } from "../shared/app";

export interface StatusBarStatsSnapshot {
  readonly words: number;
  readonly characters: number;
}

export interface StatusBarSources {
  readonly readStats?: () => StatusBarStatsSnapshot | null;
  readonly subscribeStats?: (listener: () => void) => () => void;
  readonly readActiveNote?: () => { readonly path: string } | null;
  readonly readZoomLevel?: () => number;
  readonly readEditorFontSize?: () => number;
  readonly subscribeSettings?: (listener: () => void) => () => void;
  readonly defaultZoomLevel?: number;
  readonly defaultEditorFontSize?: number;
}

export interface MountStatusBarOptions extends StatusBarSources {
  readonly app?: App;
  readonly commands: CommandService;
}

export interface StatusBarHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

const DEFAULT_ZOOM_LEVEL = 100;
const DEFAULT_EDITOR_FONT_SIZE = 16;

const PILL_CLASS =
  "h-5 px-1.5 py-0 rounded sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]";

interface PluginItemRecord {
  btn: VanillaControl<VanillaButtonOptions>;
  tooltip: VanillaTooltip | null;
  text: string;
  tooltipText?: string;
}

export function mountStatusBar(options: MountStatusBarOptions): StatusBarHandle {
  const { app, commands } = options;
  const defaultZoom = options.defaultZoomLevel ?? DEFAULT_ZOOM_LEVEL;
  const defaultFontSize = options.defaultEditorFontSize ?? DEFAULT_EDITOR_FONT_SIZE;
  const readStats = options.readStats ?? (() => null);
  const readActiveNote = options.readActiveNote ?? (() => null);
  const readZoomLevel =
    options.readZoomLevel ??
    (() => {
      const val = app?.settings.get("zoomLevel");
      return typeof val === "number" ? val : defaultZoom;
    });
  const readEditorFontSize =
    options.readEditorFontSize ??
    (() => {
      const val = app?.settings.get("editorFontSize");
      return typeof val === "number" ? val : defaultFontSize;
    });
  let destroyed = false;

  const footer = document.createElement("footer");
  footer.setAttribute("data-basalt-status-bar", "");
  footer.className = `fixed bottom-0 right-0 z-40 flex min-h-[var(--sat-chrome-status-bar-height)] w-auto items-center justify-end gap-1 rounded-tl-[var(--sat-radius-md)] ${sashBorder("top", "start")} bg-[color-mix(in_oklch,var(--sat-surface-2)_88%,transparent)] backdrop-blur-xs px-2.5 py-1 sat-type-compact tabular-nums text-[var(--sat-text-muted)] opacity-75 transition-opacity duration-150 hover:opacity-100 select-none`;

  const mainRow = document.createElement("div");
  mainRow.className = "flex items-center gap-3";

  const indexingEl = document.createElement("span");
  indexingEl.className = "opacity-70";
  mainRow.appendChild(indexingEl);

  const zoomBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Reset app zoom",
    className: PILL_CLASS,
    attributes: { "data-testid": "status-zoom-pill" },
    onClick: () => {
      void commands.execute("view:zoom-reset");
    },
  });
  const zoomTooltip = mountVanillaTooltip({
    triggerEl: zoomBtn.element,
    text: "Reset app zoom (Ctrl+0)",
    side: "top",
  });

  const fontBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Reset editor font size",
    className: PILL_CLASS,
    attributes: { "data-testid": "status-editor-font-pill" },
    onClick: () => {
      void commands.execute("view:reset-editor-font");
    },
  });
  const fontTooltip = mountVanillaTooltip({
    triggerEl: fontBtn.element,
    text: "Reset editor font size",
    side: "top",
  });

  const statsEl = document.createElement("div");
  statsEl.className = "flex items-center gap-3 font-normal";
  const wordCountEl = document.createElement("span");
  wordCountEl.setAttribute("data-testid", "status-word-count");
  const charCountEl = document.createElement("span");
  charCountEl.setAttribute("data-testid", "status-character-count");
  statsEl.append(wordCountEl, charCountEl);

  const pluginRow = document.createElement("div");
  pluginRow.className = "flex items-center gap-1";

  footer.appendChild(mainRow);

  const pluginRecords = new Map<string, PluginItemRecord>();

  const renderIndexing = () => {
    const snap = app?.vault?.indexingSnapshot;
    const label = snap?.isIndexing
      ? snap.progress && snap.progress.total > 0
        ? `Indexing ${snap.progress.indexed}/${snap.progress.total}`
        : "Indexing…"
      : "Ready";
    if (indexingEl.textContent !== label) indexingEl.textContent = label;
  };

  const renderSettingsPills = () => {
    const zoomLevel = readZoomLevel();
    const editorFontSize = readEditorFontSize();

    if (zoomLevel !== defaultZoom) {
      zoomBtn.element.textContent = `${zoomLevel}%`;
      if (!zoomBtn.element.parentElement) {
        mainRow.insertBefore(zoomBtn.element, fontBtn.element.parentElement ? fontBtn.element : statsEl.parentElement ? statsEl : null);
      }
    } else {
      zoomBtn.element.remove();
    }

    if (editorFontSize !== defaultFontSize) {
      fontBtn.element.textContent = `${editorFontSize}px`;
      if (!fontBtn.element.parentElement) {
        mainRow.insertBefore(fontBtn.element, statsEl.parentElement ? statsEl : null);
      }
    } else {
      fontBtn.element.remove();
    }
  };

  const renderStats = (reveal = false) => {
    const activeNote = readActiveNote();
    const stats = readStats();
    if (activeNote && stats) {
      wordCountEl.textContent = `${stats.words.toLocaleString()} ${stats.words === 1 ? "word" : "words"}`;
      charCountEl.textContent = `${stats.characters.toLocaleString()} ${stats.characters === 1 ? "character" : "characters"}`;
      if (!statsEl.parentElement) mainRow.appendChild(statsEl);
      if (reveal) statsEl.style.display = "";
    } else {
      statsEl.remove();
    }
  };

  const destroyPluginRecord = (rec: PluginItemRecord) => {
    rec.tooltip?.destroy();
    rec.btn.destroy();
    rec.btn.element.remove();
  };

  const renderPluginItems = () => {
    const statusBarItems = app?.plugins?.registry.statusBarItems ?? {};
    const items: PluginStatusBarRegistration[] = Object.values(statusBarItems);
    const seen = new Set<string>();
    for (const item of items) {
      seen.add(item.pluginId);
      const existing = pluginRecords.get(item.pluginId);
      if (existing) {
        if (existing.text !== item.text) {
          existing.text = item.text;
          existing.btn.element.textContent = item.text;
        }
        if (existing.tooltipText !== item.tooltip) {
          existing.tooltipText = item.tooltip;
          if (item.tooltip) {
            if (existing.tooltip) {
              existing.tooltip.update({ text: item.tooltip });
            } else {
              existing.tooltip = mountVanillaTooltip({
                triggerEl: existing.btn.element,
                text: item.tooltip,
                side: "top",
              });
            }
          } else {
            existing.tooltip?.destroy();
            existing.tooltip = null;
          }
        }
      } else {
        const btn = mountVanillaButton({
          type: "button",
          ariaLabel: item.tooltip || item.text,
          className: PILL_CLASS,
          attributes: { "data-plugin-status-id": item.pluginId },
          onClick: () => {
            void commands.execute(`plugin:${item.pluginId}:status`);
          },
        });
        btn.element.textContent = item.text;
        const tooltip = item.tooltip
          ? mountVanillaTooltip({
              triggerEl: btn.element,
              text: item.tooltip,
              side: "top",
            })
          : null;
        pluginRecords.set(item.pluginId, {
          btn,
          tooltip,
          text: item.text,
          tooltipText: item.tooltip,
        });
        pluginRow.appendChild(btn.element);
      }
    }
    for (const [pluginId, rec] of pluginRecords) {
      if (seen.has(pluginId)) continue;
      pluginRecords.delete(pluginId);
      destroyPluginRecord(rec);
    }
    if (items.length > 0) {
      if (!pluginRow.parentElement) footer.appendChild(pluginRow);
    } else {
      pluginRow.remove();
    }
  };

  // Initial synchronous paint
  renderIndexing();
  renderSettingsPills();
  renderStats(true);
  renderPluginItems();

  const cleanups: Array<() => void> = [];

  if (app?.vault) {
    cleanups.push(app.vault.subscribeIndexing(() => {
      if (!destroyed) renderIndexing();
    }));
  }

  if (app?.plugins) {
    cleanups.push(
      app.plugins.subscribe(() => {
        if (!destroyed) renderPluginItems();
      }),
    );
  }

  if (options.subscribeSettings) {
    cleanups.push(
      options.subscribeSettings(() => {
        if (!destroyed) renderSettingsPills();
      }),
    );
  } else if (app?.settings) {
    cleanups.push(
      app.settings.onChanged(({ key }) => {
        if (key !== "zoomLevel" && key !== "editorFontSize") return;
        if (!destroyed) renderSettingsPills();
      }),
    );
  }

  const events = app?.events ?? getAppRuntime()?.app?.events;
  if (events) {
    cleanups.push(
      events.on("workspace:active-note-changed", () => {
        if (statsEl.parentElement) statsEl.style.display = "none";
        afterPaint(() => {
          if (!destroyed) renderStats(true);
        });
      }),
    );
  }

  if (options.subscribeStats) {
    cleanups.push(
      options.subscribeStats(() => {
        afterPaint(() => {
          if (!destroyed) renderStats(false);
        });
      }),
    );
  }

  return {
    element: footer,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const cleanup of cleanups) cleanup();
      cleanups.length = 0;
      for (const rec of pluginRecords.values()) destroyPluginRecord(rec);
      pluginRecords.clear();
      zoomTooltip.destroy();
      zoomBtn.destroy();
      fontTooltip.destroy();
      fontBtn.destroy();
      footer.remove();
    },
  };
}
