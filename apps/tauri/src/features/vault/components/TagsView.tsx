import { useVirtualizer } from "@tanstack/react-virtual";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState, type FC } from "react";
import { IconTag, IconSearch, IconX } from "@tabler/icons-react";
import type { TagEntry } from "../types";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";

interface TagsViewProps {
  /** Click a tag — opens search with `tag:<tag>`. */
  onOpenTag: (tag: string) => void;
}

/**
 * Right-dock Tags pane. Loads `get_tag_counts` (vault tags + per-tag note
 * counts, frontmatter and body) and renders a virtualized list sorted by
 * count descending, matching Obsidian's tag pane tree-item styling.
 */
export const TagsView: FC<TagsViewProps> = ({ onOpenTag }) => {
  const parentRef = useRef<HTMLDivElement>(null);
  const [tags, setTags] = useState<TagEntry[] | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    invoke<TagEntry[]>("get_tag_counts")
      .then((rows) => {
        if (!cancelled) setTags(rows);
      })
      .catch((err) => {
        console.error("[tags] get_tag_counts failed:", err);
        if (!cancelled) setError("Could not load tags.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredTags = useMemo(() => {
    if (!tags) return null;
    const q = filter.trim().toLowerCase();
    return q ? tags.filter((t) => t.tag.toLowerCase().includes(q)) : tags;
  }, [tags, filter]);

  const rowVirtualizer = useVirtualizer({
    count: filteredTags?.length ?? 0,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 10,
    paddingStart: 4,
    paddingEnd: 4,
  });

  const title = useMemo(
    () => (tags ? `${tags.length} tags` : undefined),
    [tags],
  );

  return (
    <div className="flex flex-col h-full bg-[var(--sat-surface-1)] overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-[var(--sat-layout-border)] shrink-0">
        <IconTag
          size={13}
          stroke={1.6}
          className="text-[var(--sat-text-muted)] shrink-0"
        />
        <span className="text-xs font-semibold text-[var(--sat-text-primary)] uppercase tracking-wide">
          Tags
        </span>
        {title && (
          <span className="ml-auto text-xs text-[var(--sat-text-muted)] tabular-nums">
            {title}
          </span>
        )}
      </div>

      {/* Search filter input (Obsidian parity) */}
      {tags && tags.length > 3 && (
        <div className="px-2 pt-1.5 pb-1 shrink-0">
          <div className="relative flex items-center">
            <IconSearch
              size={12}
              className="pointer-events-none absolute left-2 text-[var(--sat-text-muted)]"
            />
            <Input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter tags…"
              aria-label="Filter tags"
              className="h-7 w-full rounded bg-[var(--sat-surface-2)] pl-6 pr-6 text-xs text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] border border-[var(--sat-layout-border)] focus:outline-hidden focus:border-[var(--sat-accent-primary)]"
            />
            {filter && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setFilter("")}
                aria-label="Clear filter"
                className="absolute right-1 size-5 rounded-full text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]"
              >
                <IconX size={11} />
              </Button>
            )}
          </div>
        </div>
      )}

      {/* List */}
      <div ref={parentRef} className="flex-1 overflow-auto px-1 py-1">
        {error ? (
          <p className="px-4 py-3 text-xs text-[var(--sat-state-danger)]">
            {error}
          </p>
        ) : tags === null ? (
          <p className="px-4 py-3 text-xs text-[var(--sat-text-muted)]">
            Loading…
          </p>
        ) : tags.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 px-4">
            <p className="text-xs text-[var(--sat-text-muted)] text-center">
              No tags yet. Tag a note with{" "}
              <code className="text-[var(--sat-text-secondary)]">#tag</code>.
            </p>
          </div>
        ) : filteredTags && filteredTags.length === 0 ? (
          <p className="px-4 py-3 text-xs text-[var(--sat-text-muted)]">
            No matches for “{filter}”.
          </p>
        ) : (
          <div
            style={{
              height: rowVirtualizer.getTotalSize(),
              position: "relative",
            }}
          >
            {rowVirtualizer.getVirtualItems().map((vItem) => {
              const entry = filteredTags![vItem.index];
              return (
                <div
                  key={entry.tag}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${vItem.start}px)`,
                  }}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => onOpenTag(entry.tag)}
                    title={`Show notes tagged #${entry.tag}`}
                    className="group flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-[13px] font-normal text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] h-7"
                  >
                    <span className="truncate">#{entry.tag}</span>
                    <span className="ml-auto shrink-0 text-[11px] tabular-nums text-[var(--sat-text-muted)] group-hover:text-[var(--sat-text-secondary)]">
                      {entry.count}
                    </span>
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
