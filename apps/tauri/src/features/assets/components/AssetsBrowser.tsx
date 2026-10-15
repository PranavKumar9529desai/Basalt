import { useEffect, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { invoke } from "@tauri-apps/api/core";
import { IconTag, IconCopy } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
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

export function AssetsBrowser() {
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
    estimateSize: () => 36,
    overscan: 10,
  });

  const handleOpen = async (path: string) => {
    try {
      await invoke("open_vault_path", { path });
    } catch (err) {
      console.error("[assets] open failed:", err);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--sat-surface-2)] overflow-hidden">
      {/* Audit summary bar */}
      {auditReport && (
        <div className="flex items-center gap-3 px-3 py-1.5 border-b border-[var(--sat-layout-border)] text-[10px] text-[var(--sat-text-muted)] shrink-0">
          <span>{filteredAssets.length} assets</span>
          {auditReport.orphan_count > 0 && (
            <span className="text-[var(--sat-state-warning)]">
              {auditReport.orphan_count} orphan
              {auditReport.orphan_count !== 1 && "s"}
            </span>
          )}
          {auditReport.duplicate_count > 0 && (
            <span className="text-[var(--sat-state-danger)]">
              {auditReport.duplicate_count} dup
              {auditReport.duplicate_count !== 1 && "s"}
            </span>
          )}
          {auditReport.orphan_count > 0 || auditReport.duplicate_count > 0 ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={runCleanup}
                    aria-label="Delete orphaned assets and consolidate duplicates"
                    className="ml-auto px-2 py-0.5 text-[10px] bg-[var(--sat-state-danger)]/15 text-[var(--sat-state-danger)] hover:bg-[var(--sat-state-danger)]/25"
                  >
                    Clean up
                  </Button>
                }
              />
              <TooltipContent>
                Delete orphaned assets and consolidate duplicates
              </TooltipContent>
            </Tooltip>
          ) : (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={runReorganize}
                    aria-label="Apply current organization/naming rules to every attachment"
                    className="ml-auto px-2 py-0.5 text-[10px] bg-[var(--sat-accent-primary)]/15 text-[var(--sat-accent-primary)] hover:bg-[var(--sat-accent-primary)]/25"
                  >
                    Reorganize
                  </Button>
                }
              />
              <TooltipContent>
                Apply current organization/naming rules to every attachment
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      )}

      {/* Filter tabs */}
      <div className="flex gap-1 px-2 py-1.5 border-b border-[var(--sat-layout-border)] shrink-0 overflow-x-auto">
        {FILTER_TABS.map((tab) => (
          <Button
            key={tab.key}
            type="button"
            variant={filter === tab.key ? "sat-primary" : "ghost"}
            onClick={() => setFilter(tab.key)}
            className={`px-2 py-0.5 text-[11px] h-6 rounded ${
              filter !== tab.key &&
              "text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
            }`}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      {/* Search + toggles */}
      <div className="flex items-center gap-1.5 px-2 py-1.5 shrink-0">
        <Input
          type="text"
          placeholder="Filter…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-7 flex-1 rounded bg-[var(--sat-surface-1)] px-2 text-xs text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] border border-[var(--sat-layout-border)] focus:outline-hidden focus:border-[var(--sat-accent-primary)]"
        />
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setShowOrphansOnly(!showOrphansOnly)}
                className={`size-7 rounded ${
                  showOrphansOnly
                    ? "bg-[var(--sat-state-warning)]/20 text-[var(--sat-state-warning)]"
                    : "text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
                }`}
                aria-label="Show only orphaned assets"
              >
                <IconTag size={13} />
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
                size="icon"
                onClick={() => setShowDuplicatesOnly(!showDuplicatesOnly)}
                className={`size-7 rounded ${
                  showDuplicatesOnly
                    ? "bg-[var(--sat-state-danger)]/20 text-[var(--sat-state-danger)]"
                    : "text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
                }`}
                aria-label="Show only duplicates"
              >
                <IconCopy size={13} />
              </Button>
            }
          />
          <TooltipContent>Show only duplicates</TooltipContent>
        </Tooltip>
      </div>

      {/* Virtualized list */}
      <div ref={parentRef} className="flex-1 overflow-auto">
        {loading ? (
          <div className="p-4 text-xs text-[var(--sat-text-muted)] text-center">
            Loading…
          </div>
        ) : filteredAssets.length === 0 ? (
          <div className="p-4 text-xs text-[var(--sat-text-muted)] text-center">
            No assets found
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
                  <AssetRow asset={asset} onOpen={handleOpen} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
