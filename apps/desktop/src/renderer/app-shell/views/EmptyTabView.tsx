import { useKeybindingService } from "@workspace/keybindings/react";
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
  const commands = useKeybindingService().getCommandService();
  return (
    <div className="flex h-full w-full items-center justify-center p-6">
      <div className="flex w-52 flex-col gap-2">
        {QUICK_ACTIONS.map(({ label, icon, command, shortcut }) => (
          <Button
            key={command}
            type="button"
            variant="outline"
            onClick={() => void commands.execute(command)}
            className="group h-9 w-full justify-start gap-2.5 rounded-full border-[color-mix(in_oklch,var(--sat-layout-border)_85%,transparent)] bg-transparent px-3.5 sat-type-body font-normal text-[var(--sat-text-primary)] transition-[background-color,border-color,color] duration-150 hover:border-[color-mix(in_oklch,var(--sat-text-muted)_40%,var(--sat-layout-border))] hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_5%,transparent)]"
          >
            <Icon
              name={icon}
              size={15}
              className="text-[var(--sat-text-muted)] transition-colors group-hover:text-[var(--sat-text-primary)]"
            />
            <span>{label}</span>
            {shortcut ? (
              <kbd className="ml-auto rounded-full bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)] px-2 py-0.5 font-sans sat-type-micro text-[var(--sat-text-muted)]">
                {shortcut}
              </kbd>
            ) : null}
          </Button>
        ))}
      </div>
    </div>
  );
}
