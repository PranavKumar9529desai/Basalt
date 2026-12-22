import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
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
import { getActiveNote, type ActiveNote } from "../shared/hooks/useActiveNote";
import { useIndexingSnapshot } from "../features/vault";
import type { App } from "../shared/app";
import { getAppRuntime } from "../shared/actions/appRuntimeRef";
import { afterPaint } from "@workspace/ui/lib/afterPaint";

export interface StatusBarProps {
  /** Live app hub, injected by the workspace host that mounts the bar. */
  app?: App;
}

type StatCounts = { words: number; characters: number };
interface StatusSnapshot {
  note: ActiveNote | null;
  stats: StatCounts | null;
  version: number;
}

function currentStats(): StatCounts | null {
  const state = useEditorStatusStore.getState();
  return state.selectionStats ?? state.docStats;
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
  const zoomLevel = useSetting("zoomLevel");
  const editorFontSize = useSetting("editorFontSize");
  const statsRef = useRef<HTMLDivElement | null>(null);
  const [snapshot, setSnapshot] = useState<StatusSnapshot>(() => ({
    note: getActiveNote(),
    stats: currentStats(),
    version: 0,
  }));
  const { note: activeNote, stats } = snapshot;

  // Reveal the stats block after React commits the pulled values, closing
  // the gap between the synchronous hide and the new commit.
  useLayoutEffect(() => {
    if (statsRef.current) statsRef.current.style.display = "";
  }, [snapshot.version]);

  useEffect(() => {
    const events = app?.events ?? getAppRuntime()?.app?.events;
    if (!events) return;
    let cancelled = false;
    const off = events.on("workspace:active-note-changed", () => {
      if (statsRef.current) statsRef.current.style.display = "none";
      afterPaint(() => {
        if (cancelled) return;
        setSnapshot((previous) => ({
          note: getActiveNote(),
          stats: currentStats(),
          version: previous.version + 1,
        }));
      });
    });
    return () => {
      cancelled = true;
      off();
    };
  }, [app]);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = useEditorStatusStore.subscribe(() => {
      afterPaint(() => {
        if (cancelled) return;
        setSnapshot((previous) => ({
          ...previous,
          stats: currentStats(),
        }));
      });
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const indexingSnapshot = useIndexingSnapshot(app?.vault);
  const indexingLabel = indexingSnapshot.isIndexing
    ? indexingSnapshot.progress && indexingSnapshot.progress.total > 0
      ? `Indexing ${indexingSnapshot.progress.indexed}/${indexingSnapshot.progress.total}`
      : "Indexing…"
    : "Ready";

  return (
    <footer
      data-basalt-status-bar=""
      className={`fixed bottom-0 right-0 z-40 flex min-h-[var(--sat-chrome-status-bar-height)] w-auto items-center justify-end gap-1 rounded-tl-[var(--sat-radius-md)] ${sashBorder("top", "start")} bg-[color-mix(in_oklch,var(--sat-surface-2)_88%,transparent)] backdrop-blur-xs px-2.5 py-1 sat-type-compact tabular-nums text-[var(--sat-text-muted)] opacity-75 transition-opacity duration-150 hover:opacity-100 select-none`}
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
          <div ref={statsRef} className="flex items-center gap-3 font-normal">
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
