import { commandService } from "@workspace/commands";
import { Button } from "@workspace/ui/components/ui/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import type { ViewProps } from "@workspace/views";
import { useTabsStore } from "../../features/tabs";

/**
 * Obsidian's "New tab" view: a real tab whose only job is to offer the three
 * ways out — create a note, go to a file, or close. The tab is durable until
 * the user picks one, which is why a plain tree click can fill it.
 */
export function EmptyTabView({ tab }: ViewProps) {
  return (
    <EmptyState
      title="New tab"
      description="Create a note, open an existing file, or close this tab."
      actions={
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            type="button"
            onClick={() => void commandService.execute("app:new-file")}
          >
            Create new note
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => void commandService.execute("switcher:open")}
          >
            Go to file
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => useTabsStore.getState().closeTab(tab.id)}
          >
            Close
          </Button>
        </div>
      }
    />
  );
}
