import { useCallback, useDeferredValue, useEffect, useState, useSyncExternalStore } from "react";
import { commandService } from "@workspace/commands";
import { sashBorder } from "@workspace/ui/components/sash";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts that must stay out of the boot graph
import {
  getPluginRegistrySnapshot,
  subscribePluginHostClient,
} from "../features/plugins/lib/pluginClientRef";
import { useEditorStatusStore } from "../features/editor";
import {
  EDITOR_FONT_SIZE_BOUNDS,
  useSetting,
  ZOOM_BOUNDS,
} from "../features/settings";
import { useActiveNote } from "../shared/hooks/useActiveNote";
import type { App } from "../shared/app";
import type { IndexingProgressPayload } from "../shared/app/types";

interface IndexingSnapshot {
  indexing: boolean;
  progress: IndexingProgressPayload | null;
}

export interface StatusBarProps {
  /** Live app hub, injected by the workspace host that mounts the bar. */
  app?: App;
}

/** Initial snapshot from the hub vault client (it tracks the same events),
 *  so a late-mounted bar does not flash "Ready" over a running index. */
function readIndexingSnapshot(app: App | undefined): IndexingSnapshot {
  const vault = app?.vault;
  return {
    indexing: vault?.isIndexing ?? false,
    progress: vault?.indexingProgress ?? null,
  };
}

/**
 * StatusBar — Obsidian-style floating status pill (ADR-049).
 *
 * Recovered `.status-bar`: `position: fixed`, right/bottom 0, width auto,
 * `min-height: 18px`, padding 4px, `gap: 4px`, `justify-content: flex-end`,
 * `background: var(--background-secondary)`, top+left borders only,
 * radius `8px 0 0 0`, font 12px, tabular numerals. It overlays the workspace
 * rather than consuming a layout row.
 */
export function StatusBar({ app }: StatusBarProps = {}) {
  const subscribePlugins = useCallback(
    (listener: () => void) =>
      app?.plugins
        ? app.plugins.subscribe(listener)
        : subscribePluginHostClient(listener),
    [app],
  );
  const getPluginSnapshot = useCallback(
    () => app?.plugins?.registry ?? getPluginRegistrySnapshot(),
    [app],
  );
  const pluginRegistry = useSyncExternalStore(subscribePlugins, getPluginSnapshot);
  const statusBarItems = Object.values(pluginRegistry.statusBarItems);
  const activeNote = useDeferredValue(useActiveNote());
  const zoomLevel = useSetting("zoomLevel");
  const editorFontSize = useSetting("editorFontSize");
  const docStats = useDeferredValue(useEditorStatusStore((s) => s.docStats));
  const selectionStats = useDeferredValue(
    useEditorStatusStore((s) => s.selectionStats),
  );
  // Selection counts override document totals while a selection is live.
  const stats = selectionStats ?? docStats;

  const [indexingState, setIndexingState] = useState<IndexingSnapshot>(() =>
    readIndexingSnapshot(app),
  );
  useEffect(() => {
    if (!app) return;
    const events = app.events;
    setIndexingState(readIndexingSnapshot(app));
    const offs = [
      events.on("vault:indexing-progress", (payload) => {
        if (payload.total <= 0) return;
        setIndexingState({
          indexing: !(
            payload.indexed >= payload.total || payload.percentage >= 100
          ),
          progress: payload,
        });
      }),
      events.on("vault:indexing-complete", () => {
        setIndexingState((prev) => ({
          indexing: false,
          progress: prev.progress,
        }));
      }),
      events.on("vault:reset", () =>
        setIndexingState({ indexing: false, progress: null }),
      ),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [app]);
  const indexingLabel = indexingState.indexing
    ? indexingState.progress && indexingState.progress.total > 0
      ? `Indexing ${indexingState.progress.indexed}/${indexingState.progress.total}`
      : "Indexing…"
    : "Ready";

  return (
    <footer
      data-basalt-status-bar=""
      className={`fixed bottom-0 right-0 z-40 flex min-h-[var(--sat-chrome-status-bar-height)] w-auto items-center justify-end gap-1 rounded-tl-[var(--sat-radius-md)] ${sashBorder("top", "start")} bg-[var(--sat-surface-2)] px-1 py-1 sat-type-compact tabular-nums text-[var(--sat-text-muted)] select-none`}
    >
      <div className="flex items-center gap-3">
        <span className="opacity-70">{indexingLabel}</span>
        {zoomLevel !== ZOOM_BOUNDS.default && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  data-testid="status-zoom-pill"
                  onClick={() => {
                    commandService.execute("view:zoom-reset");
                  }}
                  className="h-5 px-1.5 py-0 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]"
                >
                  <span>{zoomLevel}%</span>
                </Button>
              }
            />
            <TooltipContent>Reset app zoom (Ctrl+0)</TooltipContent>
          </Tooltip>
        )}
        {editorFontSize !== EDITOR_FONT_SIZE_BOUNDS.default && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  data-testid="status-editor-font-pill"
                  onClick={() => {
                    commandService.execute("view:reset-editor-font");
                  }}
                  className="h-5 px-1.5 py-0 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]"
                >
                  <span>{editorFontSize}px</span>
                </Button>
              }
            />
            <TooltipContent>Reset editor font size</TooltipContent>
          </Tooltip>
        )}
        {activeNote && stats && (
          <div className="flex items-center gap-3 font-normal">
            <span data-testid="status-word-count">
              {stats.words.toLocaleString()}{" "}
              {stats.words === 1 ? "word" : "words"}
            </span>
            <span data-testid="status-character-count">
              {stats.characters.toLocaleString()}{" "}
              {stats.characters === 1 ? "character" : "characters"}
            </span>
          </div>
        )}
      </div>

      {statusBarItems.length > 0 && (
        <div className="flex items-center gap-1">
          {statusBarItems.map((item) => {
            const button = (
              <Button
                key={item.pluginId}
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  // Execute plugin status command if associated
                  commandService.execute(`plugin:${item.pluginId}:status`);
                }}
                className="h-5 px-1.5 py-0 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]"
              >
                <span>{item.text}</span>
              </Button>
            );
            if (!item.tooltip) return button;
            return (
              <Tooltip key={item.pluginId}>
                <TooltipTrigger render={button} />
                <TooltipContent>{item.tooltip}</TooltipContent>
              </Tooltip>
            );
          })}
        </div>
      )}
    </footer>
  );
}
