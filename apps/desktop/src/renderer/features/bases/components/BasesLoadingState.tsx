const ROW_SKELETON_COUNT = 8;

/** Full-height skeleton placeholder rendered inside `BasesView` while the initial `run_base` query is in flight. */
export function BasesLoadingState() {
  return (
    <output
      aria-label="Loading base…"
      data-bases-loading="base"
      className="block min-h-0 flex-1 overflow-hidden p-4"
    >
      <span className="sr-only">Loading base…</span>
      <div className="flex flex-col overflow-hidden rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)]">
        <div className="grid grid-cols-3 gap-4 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-2">
          <div className="h-3 w-24 rounded bg-[var(--sat-surface-3)] animate-pulse motion-reduce:animate-none" />
          <div className="h-3 w-20 rounded bg-[var(--sat-surface-3)] animate-pulse motion-reduce:animate-none" />
          <div className="h-3 w-16 rounded bg-[var(--sat-surface-3)] animate-pulse motion-reduce:animate-none" />
        </div>
        {Array.from({ length: ROW_SKELETON_COUNT }, (_, index) => (
          <div
            key={index}
            className="grid grid-cols-3 items-center gap-4 border-b border-[var(--sat-layout-border)]/60 px-3 py-2.5 last:border-b-0 animate-pulse motion-reduce:animate-none"
          >
            <div className="h-3 w-4/5 rounded bg-[var(--sat-surface-2)]" />
            <div className="h-3 w-1/2 rounded bg-[var(--sat-surface-2)]" />
            <div className="h-3 w-2/5 rounded bg-[var(--sat-surface-2)]" />
          </div>
        ))}
      </div>
    </output>
  );
}
