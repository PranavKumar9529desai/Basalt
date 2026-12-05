import { CARD_WIDTH, GRID_GAP } from "../lib/gridLayout";

const CARD_SKELETON_COUNT = 8;
const ROW_SKELETON_COUNT = 8;

export interface BasesLoadingStateProps {
  isFolder: boolean;
}

/**
 * Full-height skeleton placeholder rendered inside `BasesView` while the
 * initial `run_base` / `run_folder_base` query is in flight.
 */
export function BasesLoadingState({ isFolder }: BasesLoadingStateProps) {
  return (
    <output
      aria-label="Loading base…"
      data-bases-loading={isFolder ? "folder" : "base"}
      className="block min-h-0 flex-1 overflow-hidden p-4"
    >
      <span className="sr-only">Loading base…</span>
      {isFolder ? (
        <div
          className="grid"
          style={{
            gap: GRID_GAP,
            gridTemplateColumns: `repeat(auto-fill, minmax(${CARD_WIDTH}px, 1fr))`,
          }}
        >
          {Array.from({ length: CARD_SKELETON_COUNT }, (_, index) => (
            <div
              key={index}
              className="flex flex-col gap-3 rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/70 p-3 animate-pulse motion-reduce:animate-none"
              style={{ aspectRatio: "5 / 6" }}
            >
              <div className="h-3.5 w-3/4 rounded bg-[var(--sat-surface-3)]" />
              <div className="flex flex-1 flex-col gap-2 pt-1">
                <div className="h-2.5 w-full rounded bg-[var(--sat-surface-3)]/80" />
                <div className="h-2.5 w-5/6 rounded bg-[var(--sat-surface-3)]/70" />
                <div className="h-2.5 w-2/3 rounded bg-[var(--sat-surface-3)]/60" />
              </div>
            </div>
          ))}
        </div>
      ) : (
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
      )}
    </output>
  );
}
