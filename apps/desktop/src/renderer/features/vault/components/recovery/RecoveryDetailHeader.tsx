import type { ReactNode } from "react";
import {
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconRotate,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { Select } from "@workspace/ui/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { formatRelativeTimestamp, formatSize } from "@workspace/ui";
import type { RecoveryVersion } from "../../types";

const REASON_LABEL: Record<RecoveryVersion["reason"], string> = {
  edited: "Edited",
  deleted: "Deleted",
  restored: "Restored",
};

interface RecoveryDetailHeaderProps {
  selectedName: string | null;
  selectedDir: string;
  vaultName?: string | null;
  versions: RecoveryVersion[];
  versionsLoading: boolean;
  selectedTimestamp: string | null;
  onSelectVersion: (timestamp: string) => void;
  copyDisabled: boolean;
  copied: boolean;
  onCopy: () => void;
  restoreDisabled: boolean;
  isRestoring: boolean;
  onRestore: () => void;
  /** Tab list for Content / Changes, owned by the parent so panels share it. */
  viewTabs: ReactNode;
}

/** Identity, version picker and actions for the selected note. */
export function RecoveryDetailHeader({
  selectedName,
  selectedDir,
  vaultName,
  versions,
  versionsLoading,
  selectedTimestamp,
  onSelectVersion,
  copyDisabled,
  copied,
  onCopy,
  restoreDisabled,
  isRestoring,
  onRestore,
  viewTabs,
}: RecoveryDetailHeaderProps) {
  const options = versions.map((version) => ({
    value: version.timestamp,
    label: `${formatRelativeTimestamp(Number(version.timestamp), {
      includeSeconds: true,
    })} · ${REASON_LABEL[version.reason]}`,
  }));

  return (
    <div className="shrink-0 border-b border-[var(--sat-layout-border)]">
      <div className="flex items-center gap-2 px-3 pt-2.5 pb-1.5">
        <div className="min-w-0 flex-1">
          <div className="truncate sat-type-body font-medium text-[var(--sat-text-primary)]">
            {selectedName ?? "No note selected"}
          </div>
          <div className="truncate sat-type-micro text-[var(--sat-text-muted)]">
            {selectedName
              ? selectedDir || (vaultName ?? "")
              : (vaultName ?? "This vault")}
          </div>
        </div>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={copyDisabled}
                aria-label={copied ? "Copied" : "Copy content"}
                onClick={onCopy}
              />
            }
          >
            {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {copied ? "Copied" : "Copy content"}
          </TooltipContent>
        </Tooltip>
        <Button
          variant="sat-primary"
          size="sm"
          disabled={restoreDisabled}
          onClick={onRestore}
          className="gap-1.5"
        >
          <IconRotate size={14} />
          {isRestoring ? "Restoring…" : "Restore version"}
        </Button>
      </div>

      <div className="flex min-w-0 items-center gap-2 px-3 pb-2">
        {options.length > 0 ? (
          <Select.Root
            value={selectedTimestamp ?? undefined}
            onValueChange={(value) => {
              // Base UI reports null when the selection is cleared; ignore it
              // so a version stays selected.
              if (value !== null) onSelectVersion(value);
            }}
            items={options}
          >
            <Select.Trigger
              aria-label="Version"
              className="h-7 min-w-0 max-w-[280px]"
            >
              <Select.Value />
              <Select.Icon>
                <IconChevronDown size={12} />
              </Select.Icon>
            </Select.Trigger>
            <Select.Portal>
              <Select.Positioner sideOffset={4} align="start" className="z-[60]">
                <Select.Popup>
                  <Select.List>
                    {versions.map((version) => (
                      <Select.Item
                        key={version.timestamp}
                        value={version.timestamp}
                        className="min-w-[260px]"
                      >
                        <span className="flex min-w-0 flex-col">
                          <Select.ItemText>
                            {formatRelativeTimestamp(Number(version.timestamp), {
                              includeSeconds: true,
                            })}
                          </Select.ItemText>
                          <span className="sat-type-micro text-[var(--sat-text-muted)]">
                            {REASON_LABEL[version.reason]} ·{" "}
                            {formatSize(version.size_bytes)}
                          </span>
                        </span>
                        <Select.ItemIndicator>
                          <IconCheck size={12} className="shrink-0" />
                        </Select.ItemIndicator>
                      </Select.Item>
                    ))}
                  </Select.List>
                </Select.Popup>
              </Select.Positioner>
            </Select.Portal>
          </Select.Root>
        ) : (
          <span className="sat-type-compact text-[var(--sat-text-muted)]">
            {versionsLoading ? "Loading versions…" : "No versions"}
          </span>
        )}
        <div className="ml-auto">{viewTabs}</div>
      </div>
    </div>
  );
}
