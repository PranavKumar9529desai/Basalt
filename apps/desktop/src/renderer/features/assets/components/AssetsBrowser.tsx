import { Icon } from "@workspace/ui/components/icons";
import { useEffect, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Badge } from "@workspace/ui/components/ui/badge";
import { Button } from "@workspace/ui/components/ui/button";
import { FileTreeSkeleton } from "@workspace/ui/components/file-tree";
import { Input } from "@workspace/ui/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { useAssetsStore, useFilteredAssets, useAssetsActions } from "../store";
import type { AssetFilter } from "../types";
import { AssetRow } from "./AssetRow";

const FILTER_TABS: { key: AssetFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "image", label: "Images" },
  { key: "audio", label: "Audio" },
  { key: "video", label: "Video" },
  { key: "document", label: "Docs" },
  { key: "other", label: "Other" },
];

const ROW_HEIGHT = 26;

export function AssetsBrowser({ onOpen }: { onOpen: (path: string) => void }) {
  const filter = useAssetsStore((s) => s.filter);
  const search = useAssetsStore((s) => s.search);
  const showDuplicatesOnly = useAssetsStore((s) => s.showDuplicatesOnly);
  const showOrphansOnly = useAssetsStore((s) => s.showOrphansOnly);
  const loading = useAssetsStore((s) => s.loading);
  const auditReport = useAssetsStore((s) => s.auditReport);

  const { setFilter, setSearch, setShowDuplicatesOnly, setShowOrphansOnly } =
    useAssetsStore.getState();
  const { refresh, runCleanup, runReorganize } = useAssetsActions();
  const filteredAssets = useFilteredAssets();
  const parentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const rowVirtualizer = useVirtualizer({
    count: filteredAssets.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  const orphans = auditReport?.orphan_count ?? 0;
  const duplicates = auditReport?.duplicate_count ?? 0;
  const hasIssues = orphans > 0 || duplicates > 0;

  const toggleClass = (active: boolean, state: string) =>
    `size-7 rounded-[var(--sat-radius-sm)] ${
      active
        ? `bg-[var(--${state})]/15 text-[var(--${state})] hover:bg-[var(--${state})]/20`
        : "text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
    }`;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--sat-surface-2)]">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-[var(--sat-layout-border)] px-2">
        <span className="sat-type-label font-medium uppercase tracking-wider text-[var(--sat-text-muted)]">
          Assets
        </span>
        <span className="sat-type-micro tabular-nums text-[var(--sat-text-faint)]">
          {filteredAssets.length}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          {orphans > 0 && (
            <Badge
              variant="outline"
              className="h-4 rounded-full border-[var(--sat-state-warning)]/35 bg-[var(--sat-state-warning)]/10 px-1.5 sat-type-micro text-[var(--sat-state-warning)]"
            >
              {orphans} orphan{orphans === 1 ? "" : "s"}
            </Badge>
          )}
          {duplicates > 0 && (
            <Badge
              variant="outline"
              className="h-4 rounded-full border-[var(--sat-state-danger)]/35 bg-[var(--sat-state-danger)]/10 px-1.5 sat-type-micro text-[var(--sat-state-danger)]"
            >
              {duplicates} dup{duplicates === 1 ? "" : "s"}
            </Badge>
          )}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant={hasIssues ? "ghost" : "outline"}
                  size="xs"
                  data-agent-confirm={
                    hasIssues
                      ? `Deletes ${orphans} orphaned asset(s) and consolidates ${duplicates} duplicate(s)`
                      : undefined
                  }
                  onClick={hasIssues ? runCleanup : runReorganize}
                  className={
                    hasIssues
                      ? "h-6 px-2 text-[var(--sat-state-danger)] hover:bg-[var(--sat-state-danger)]/10 hover:text-[var(--sat-state-danger)]"
                      : "h-6 px-2"
                  }
                >
                  {hasIssues ? "Clean up" : "Reorganize"}
                </Button>
              }
            />
            <TooltipContent>
              {hasIssues
                ? "Delete orphaned assets and consolidate duplicates"
                : "Apply current organization and naming rules to every attachment"}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      <Tabs
        value={filter}
        onValueChange={(v) => {
          if (v !== null) setFilter(v);
        }}
      >
        <TabsList
          variant="line"
          className="h-7 w-full shrink-0 justify-start gap-3 overflow-x-auto rounded-none border-b border-[var(--sat-layout-border)] px-2 group-data-[orientation=horizontal]/tabs:h-7"
        >
          {FILTER_TABS.map((tab) => (
            <TabsTrigger
              key={tab.key}
              value={tab.key}
              className="h-7 flex-none rounded-none border-x-0 border-t-0 border-b-2 border-transparent px-0 sat-type-compact font-normal text-[var(--sat-text-muted)] data-[selected]:font-medium data-[selected]:text-[var(--sat-text-primary)]"
              style={
                filter === tab.key
                  ? { borderBottomColor: "var(--sat-accent-primary)" }
                  : undefined
              }
            >
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="flex shrink-0 items-center gap-1.5 px-2 py-1.5">
        <div className="relative flex min-w-0 flex-1 items-center">
          <Icon name="search"
            size={12}
            className="pointer-events-none absolute left-2 text-[var(--sat-text-muted)]"
          />
          <Input
            type="text"
            placeholder="Filter assets…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-7 w-full rounded-[var(--sat-radius-sm)] border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] py-0 pl-6 pr-2 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus:border-[var(--sat-accent-primary)] focus:outline-hidden"
          />
        </div>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setShowOrphansOnly(!showOrphansOnly)}
                aria-label="Show only orphaned assets"
                aria-pressed={showOrphansOnly}
                className={toggleClass(showOrphansOnly, "sat-state-warning")}
              >
                <Icon name="tag" size={14} />
              </Button>
            }
          />
          <TooltipContent>Show only orphaned assets</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setShowDuplicatesOnly(!showDuplicatesOnly)}
                aria-label="Show only duplicates"
                aria-pressed={showDuplicatesOnly}
                className={toggleClass(showDuplicatesOnly, "sat-state-danger")}
              >
                <Icon name="copy" size={14} />
              </Button>
            }
          />
          <TooltipContent>Show only duplicates</TooltipContent>
        </Tooltip>
      </div>

      <div ref={parentRef} className="flex-1 overflow-auto px-1 pb-8">
        {loading ? (
          <div className="px-1 pt-1">
            <FileTreeSkeleton label="Loading assets…" />
          </div>
        ) : filteredAssets.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
            <Icon name="photo" size={22} stroke={1.5} className="text-[var(--sat-text-faint)]" />
            <p className="sat-type-compact font-medium text-[var(--sat-text-primary)]">
              No assets
            </p>
            <p className="max-w-44 sat-type-label leading-relaxed text-[var(--sat-text-muted)]">
              {search || filter !== "all" || showOrphansOnly || showDuplicatesOnly
                ? "Nothing matches this filter."
                : "Paste or drop a file into a note to add one."}
            </p>
          </div>
        ) : (
          <div
            className="relative w-full"
            style={{ height: rowVirtualizer.getTotalSize() }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const asset = filteredAssets[virtualRow.index];
              return (
                <div
                  key={asset.path}
                  className="absolute w-full"
                  style={{
                    top: virtualRow.start,
                    height: virtualRow.size,
                  }}
                >
                  <AssetRow asset={asset} onOpen={onOpen} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
