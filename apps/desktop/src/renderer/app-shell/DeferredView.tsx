import { Icon } from "@workspace/ui/components/icons";
import type { FC } from "react";
import { useTabsStore } from "../features/tabs";
import { Button } from "@workspace/ui/components/ui/button";

export interface DeferredViewProps {
  tabId: string;
  title: string;
}

export const DeferredView: FC<DeferredViewProps> = ({ tabId, title }) => {
  const loadIfDeferred = useTabsStore((s) => s.loadIfDeferred);

  return (
    <section
      aria-label={`Deferred view: ${title}`}
      className="flex h-full w-full flex-col items-center justify-center p-8 bg-[var(--sat-surface-1)] text-[var(--sat-text-muted)] select-none"
    >
      <div className="flex flex-col items-center gap-3 max-w-sm text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--sat-surface-2)] text-[var(--sat-text-secondary)] border border-[var(--sat-layout-border)]">
          <Icon name="file-text" size={22} className="opacity-70" />
        </div>
        <div className="space-y-1">
          <p className="sat-type-body font-medium text-[var(--sat-text-primary)]">
            {title}
          </p>
          <p className="sat-type-compact text-[var(--sat-text-secondary)]">
            Click to load view contents
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => loadIfDeferred(tabId)}
          className="mt-2 sat-type-compact"
        >
          Load View
        </Button>
      </div>
    </section>
  );
};
