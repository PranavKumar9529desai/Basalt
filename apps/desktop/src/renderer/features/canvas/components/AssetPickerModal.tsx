import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@workspace/platform";
import {
  IconSearch,
  IconPhoto,
  IconVideo,
  IconVolume,
  IconFileCode,
  IconX,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { Dialog, DialogContent } from "@workspace/ui/components/ui/dialog";
import { Input } from "@workspace/ui/components/ui/input";
import { useListKeyboardNav } from "@workspace/utils";
import type { AssetInfo } from "../../assets/types";
import { formatSize } from "@workspace/ui";

export interface AssetPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (asset: AssetInfo) => void;
}

const FILTER_TYPES = ["all", "image", "video", "audio", "document"] as const;

export function AssetPickerModal({
  isOpen,
  onClose,
  onSelect,
}: AssetPickerModalProps) {
  const [query, setQuery] = useState("");
  const [assets, setAssets] = useState<AssetInfo[]>([]);
  const [filterType, setFilterType] = useState<string>("all");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setQuery("");
      setFilterType("all");
      return;
    }

    let isMounted = true;
    invoke<AssetInfo[]>("get_assets")
      .then((res) => {
        if (isMounted) {
          setAssets(res || []);
        }
      })
      .catch((err) => {
        console.error("Failed to load vault assets:", err);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  const filteredAssets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return assets.filter((asset) => {
      if (filterType !== "all" && asset.file_type !== filterType) {
        return false;
      }
      if (!q) return true;
      return (
        asset.file_name.toLowerCase().includes(q) ||
        asset.path.toLowerCase().includes(q)
      );
    });
  }, [assets, query, filterType]);

  const {
    selectedIndex,
    setSelectedIndex,
    reset: resetSelection,
    onKeyDown,
  } = useListKeyboardNav({
    items: filteredAssets,
    onSelect: (item) => {
      onSelect(item);
      onClose();
    },
  });

  // Reset the highlight when the picker closes or a new asset list arrives, so a
  // stale index can never point past the end. Declared after the hook because the
  // hook owns `reset`.
  useEffect(() => {
    if (!isOpen) resetSelection();
  }, [isOpen, resetSelection]);

  useEffect(() => {
    resetSelection();
  }, [assets, resetSelection]);

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open: boolean) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        overlayClassName="bg-[var(--sat-overlay-scrim)]"
        showCloseButton={false}
        aria-label="Pick asset"
        className="flex w-full max-h-[70vh] flex-col overflow-hidden rounded-xl border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-0 shadow-2xl sm:max-w-lg"
      >
        <div className="flex items-center px-4 py-3 border-b border-[var(--sat-layout-border)] gap-2">
          <IconSearch
            size={18}
            className="text-[var(--sat-text-muted)] shrink-0"
          />
          <Input
            ref={inputRef}
            type="text"
            className="flex-1 bg-transparent text-[var(--sat-text-primary)] placeholder-[var(--sat-text-muted)] outline-hidden sat-type-body"
            placeholder="Search media or asset in vault..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              resetSelection();
            }}
            onKeyDown={onKeyDown}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close"
          >
            <IconX size={16} />
          </Button>
        </div>

        <div className="flex items-center gap-1 px-4 py-1.5 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/40 sat-type-compact select-none">
          {FILTER_TYPES.map((ft) => (
            <Button
              key={ft}
              type="button"
              variant={filterType === ft ? "sat-primary" : "ghost"}
              size="sm"
              onClick={() => {
                setFilterType(ft);
                resetSelection();
              }}
              aria-pressed={filterType === ft}
              className={`h-6 px-2 py-0.5 rounded sat-type-compact capitalize ${
                filterType !== ft
                  ? "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
                  : ""
              }`}
            >
              {ft === "all" ? "All" : ft}
            </Button>
          ))}
          <span className="ml-auto sat-type-label text-[var(--sat-text-muted)]">
            {filteredAssets.length} item{filteredAssets.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto max-h-80 p-1 divide-y divide-[var(--sat-layout-border)]/30">
          {filteredAssets.length === 0 ? (
            <div className="p-6 text-center sat-type-compact text-[var(--sat-text-muted)]">
              No media found in vault matching &ldquo;{query}&rdquo;
            </div>
          ) : (
            filteredAssets.map((asset, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <Button
                  key={asset.path}
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    onSelect(asset);
                    onClose();
                  }}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`w-full flex items-center justify-between px-3 py-2 text-left sat-type-compact transition-colors rounded h-auto ${
                    isSelected
                      ? "bg-accent text-accent-foreground *:[svg]:text-accent-foreground"
                      : "text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="shrink-0 opacity-80">
                      {asset.file_type === "image" ? (
                        <IconPhoto size={16} />
                      ) : asset.file_type === "video" ? (
                        <IconVideo size={16} />
                      ) : asset.file_type === "audio" ? (
                        <IconVolume size={16} />
                      ) : (
                        <IconFileCode size={16} />
                      )}
                    </span>
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-medium truncate">
                        {asset.file_name}
                      </span>
                      <span
                        className={`sat-type-micro truncate ${
                          isSelected
                            ? "text-accent-foreground/70"
                            : "text-[var(--sat-text-muted)]"
                        }`}
                      >
                        {asset.path}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`sat-type-micro shrink-0 ml-2 ${
                      isSelected
                        ? "text-accent-foreground/70"
                        : "text-[var(--sat-text-muted)]"
                    }`}
                  >
                    {formatSize(asset.size_bytes)}
                  </span>
                </Button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
