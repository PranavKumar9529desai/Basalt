import { commandService } from "@workspace/commands";
import { Button } from "@workspace/ui/components/ui/button";
import { usePluginsStore } from "../features/plugins";
import { useActiveNoteStore } from "../features/editor";

/**
 * StatusBar — The 24px bottom bar of the workspace (ADR-048).
 *
 * Provides a clean status surface with `--sat-*` theme tokens:
 * - Left slot: Workspace and editor status indicators (e.g. Ready, word count, char count).
 * - Right slot: Dynamic plugin status items (e.g., Pomodoro timer, sync indicators).
 */
export function StatusBar() {
  const statusBarMap = usePluginsStore((s) => s.statusBarItems);
  const statusBarItems = Object.values(statusBarMap);
  const activeNote = useActiveNoteStore((s) => s.activeNote);
  const docStats = useActiveNoteStore((s) => s.docStats);
  const selectionStats = useActiveNoteStore((s) => s.selectionStats);
  // Selection counts override document totals while a selection is live.
  const stats = selectionStats ?? docStats;

  return (
    <footer
      data-basalt-status-bar=""
      className="h-6 w-full shrink-0 flex items-center justify-between px-3 bg-[var(--sat-surface-1)] border-t border-[var(--sat-layout-border)] text-xs text-[var(--sat-text-secondary)] select-none z-10"
    >
      <div className="flex items-center gap-4">
        <span className="text-[11px] opacity-70">Ready</span>
        {activeNote && stats && (
          <div className="flex items-center gap-3 text-[11px] text-[var(--sat-text-muted)] font-normal">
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

      <div className="flex items-center gap-2">
        {statusBarItems.map((item) => {
          return (
            <Button
              key={item.pluginId}
              type="button"
              variant="sat-ghost"
              size="xs"
              title={item.tooltip || item.text}
              onClick={() => {
                // Execute plugin status command if associated
                commandService.execute(`plugin:${item.pluginId}:status`);
              }}
              className="h-5 px-1.5 py-0 text-[11px] font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]"
            >
              <span>{item.text}</span>
            </Button>
          );
        })}
      </div>
    </footer>
  );
}
