import { Button } from "@workspace/ui/components/ui/button";
import { usePluginsStore } from "../store";

/**
 * Obsidian-parity Notice container.
 *
 * Renders transient notice toasts in the top-right corner whenever a plugin calls
 * `ui::show_notice(...)`. Uses `--sat-*` theme tokens and shadcn Button exclusively.
 */
export function PluginNoticeContainer() {
  const notices = usePluginsStore((s) => s.notices);
  const removeNotice = usePluginsStore((s) => s.removeNotice);

  if (notices.length === 0) return null;

  return (
    <output
      aria-live="polite"
      className="fixed top-4 right-4 z-50 flex flex-col gap-2 pointer-events-none"
    >
      {notices.map((notice) => (
        <Button
          key={notice.id}
          variant="outline"
          onClick={() => removeNotice(notice.id)}
          className="pointer-events-auto h-auto px-3.5 py-2 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] sat-type-compact font-medium text-[var(--sat-text-primary)] shadow-lg animate-in fade-in slide-in-from-top-2 duration-200 cursor-pointer hover:bg-[var(--sat-surface-3)] hover:border-[var(--sat-accent-primary)] transition-colors select-none text-left justify-start"
        >
          {notice.message}
        </Button>
      ))}
    </output>
  );
}
