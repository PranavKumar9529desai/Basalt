import { commandService } from "@workspace/commands";
import {
  Icon,
  type IconName,
} from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";

interface QuickAction {
  label: string;
  icon: IconName;
  command: string;
  shortcut?: string;
}

const QUICK_ACTIONS: QuickAction[] = [
  {
    label: "New note",
    icon: "new-file",
    command: "app:new-file",
    shortcut: "Ctrl + N",
  },
  { label: "New base", icon: "layout-grid", command: "bases:create" },
  { label: "New canvas", icon: "split-view", command: "app:new-canvas" },
  {
    label: "Go to file",
    icon: "quick-open",
    command: "switcher:open",
    shortcut: "Ctrl + O",
  },
];

/**
 * Obsidian's "New tab" view: a centered stack of quick actions. The tab is
 * durable until the user picks one, which is why a plain tree click can fill it.
 */
export function EmptyTabView() {
  return (
    <div className="flex h-full w-full items-center justify-center p-6">
      <div className="flex w-60 flex-col gap-2.5">
        {QUICK_ACTIONS.map(({ label, icon, command, shortcut }) => (
          <Button
            key={command}
            type="button"
            variant="outline"
            onClick={() => void commandService.execute(command)}
            className="h-8 w-full justify-start gap-2 rounded-full border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-3 sat-type-body font-normal text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]"
          >
            <Icon
              name={icon}
              size={15}
              className="text-[var(--sat-text-secondary)]"
            />
            <span>{label}</span>
            {shortcut ? (
              <kbd className="ml-auto font-sans sat-type-compact text-[var(--sat-text-faint)]">
                {shortcut}
              </kbd>
            ) : null}
          </Button>
        ))}
      </div>
    </div>
  );
}
