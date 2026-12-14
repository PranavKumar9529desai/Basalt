import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isMarkdownPath } from "@workspace/ui";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import type { RenameResult, ViewTabInfo } from "@workspace/views";
import { useRenameSignalStore } from "../../features/editor";
import { resolveActiveController } from "../actions/activeEditor";

export interface LeafHeaderBreadcrumb {
  name: string;
  path: string;
}

export interface LeafHeaderTitleProps {
  tab: ViewTabInfo;
  breadcrumbs?: LeafHeaderBreadcrumb[];
  nameStem: string;
  displayTitle: string;
  canEdit: boolean;
  isActive?: boolean;
  renameNote?: (
    info: { id: string; path: string },
    next: string,
  ) => Promise<RenameResult>;
  onRevealFolder?: (relPath: string) => void;
  onConsumeRenameOnOpen?: (tabId: string) => void;
}

/** Centered leaf title that doubles as the inline rename surface (F2 / click). */
export function LeafHeaderTitle({
  tab,
  breadcrumbs,
  nameStem,
  displayTitle,
  canEdit,
  isActive = true,
  renameNote,
  onRevealFolder,
  onConsumeRenameOnOpen,
}: LeafHeaderTitleProps) {
  const [mode, setMode] = useState<"display" | "edit">("display");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const sourceStemRef = useRef("");

  const startEdit = (stem: string) => {
    sourceStemRef.current = stem;
    setValue(stem);
    setError(null);
    setMode("edit");
  };

  useEffect(() => {
    if (!canEdit || isMarkdownPath(tab.path)) return;
    if (tab.renameOnOpen) {
      startEdit(nameStem);
      onConsumeRenameOnOpen?.(tab.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- creation-time trigger only
  }, [tab.id, tab.path, tab.renameOnOpen, canEdit]);

  const mountedEpochRef = useRef(
    useRenameSignalStore.getState().tabId === tab.id
      ? useRenameSignalStore.getState().seq
      : 0,
  );
  const renameEpoch = useRenameSignalStore((s) =>
    s.tabId === tab.id ? s.seq : 0,
  );
  useEffect(() => {
    if (!canEdit || isMarkdownPath(tab.path)) return;
    if (renameEpoch > mountedEpochRef.current) {
      mountedEpochRef.current = renameEpoch;
      startEdit(nameStem);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- signal epoch trigger only
  }, [renameEpoch, canEdit, tab.path]);

  useLayoutEffect(() => {
    if (mode === "edit" && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [mode]);

  const exitEdit = () => {
    setMode("display");
    setError(null);
  };

  const commit = async (focusEditor = false) => {
    if (pending || !renameNote) return;
    const next = value.trim();
    if (!next) {
      setError("name cannot be empty");
      inputRef.current?.select();
      return;
    }
    if (next === sourceStemRef.current) {
      exitEdit();
      if (focusEditor && isMarkdownPath(tab.path) && isActive) {
        const controller = resolveActiveController();
        controller?.focusBodyFromTitle(
          controller.getView()?.state.selection.main.head,
        );
      }
      return;
    }
    setPending(true);
    const result = await renameNote({ id: tab.id, path: tab.path }, next);
    setPending(false);
    if (result.ok) {
      sourceStemRef.current = next;
      exitEdit();
      if (focusEditor) {
        const controller = resolveActiveController();
        controller?.focusBodyFromTitle(
          controller.getView()?.state.selection.main.head,
        );
      }
    } else {
      setError(result.error);
      inputRef.current?.select();
    }
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      void commit(true);
    } else if (e.key === "Escape") {
      exitEdit();
    } else if (e.key === "ArrowDown") {
      const target = e.currentTarget;
      if (
        target.selectionStart === target.value.length &&
        target.selectionEnd === target.value.length
      ) {
        e.preventDefault();
        void commit(true);
      }
    }
  };

  const handleTitleBlur = () => {
    if (pending || mode !== "edit") return;
    const next = value.trim();
    if (!next || next === sourceStemRef.current) {
      exitEdit();
      return;
    }
    void commit();
  };

  if (mode === "edit" && canEdit) {
    return (
      <div className="flex max-w-full flex-col items-center">
        <Input
          ref={inputRef}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          onKeyDown={handleTitleKeyDown}
          onBlur={handleTitleBlur}
          disabled={pending}
          spellCheck={false}
          aria-label="Note title"
          data-basalt-leaf-title="true"
          className="h-6 min-w-[120px] max-w-[min(400px,60vw)] rounded border-0 bg-transparent px-2 py-0 text-left sat-type-body font-normal text-[var(--sat-text-primary)] shadow-none focus-visible:ring-0"
        />
        {error && (
          <div className="pt-0.5 text-center sat-type-compact text-[var(--sat-state-danger,var(--sat-accent-primary))]">
            {error}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 max-w-full items-center gap-1 overflow-hidden">
      {breadcrumbs && breadcrumbs.length > 0 && (
        <div className="flex min-w-0 shrink items-center gap-0.5">
          {breadcrumbs.map((crumb) => (
            <span
              key={crumb.path}
              className="flex min-w-0 items-center gap-0.5"
            >
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => onRevealFolder?.(crumb.path)}
                      aria-label={`Folder ${crumb.name}`}
                      className="h-auto max-w-[140px] min-w-0 shrink cursor-pointer border-none bg-transparent px-1 py-0.5 sat-type-body font-normal text-[var(--sat-text-muted)] transition-colors hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)] focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]"
                    >
                      <span className="min-w-0 truncate">{crumb.name}</span>
                    </Button>
                  }
                />
                <TooltipContent>
                  {`Reveal "${crumb.name}" in file explorer`}
                </TooltipContent>
              </Tooltip>
              <span
                className="shrink-0 select-none sat-type-label text-[var(--sat-text-faint)]"
                aria-hidden="true"
              >
                /
              </span>
            </span>
          ))}
        </div>
      )}
      {canEdit ? (
        <Button
          type="button"
          variant="ghost"
          onClick={() => startEdit(nameStem)}
          aria-label={`Rename ${displayTitle}`}
          className={cn(
            "h-auto min-w-0 max-w-full shrink-0 cursor-text truncate border-none bg-transparent px-1 py-0.5 text-left sat-type-body font-normal transition-colors hover:bg-transparent focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
            isActive
              ? "text-[var(--sat-text-primary)]"
              : "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
          )}
        >
          <span
            data-basalt-leaf-title=""
            className="view-header-title min-w-0 truncate"
          >
            {nameStem}
          </span>
        </Button>
      ) : (
        <span
          data-basalt-leaf-title=""
          className={cn(
            "view-header-title min-w-0 truncate px-1 py-0.5 sat-type-body font-normal",
            isActive
              ? "text-[var(--sat-text-primary)]"
              : "text-[var(--sat-text-muted)]",
          )}
        >
          {nameStem}
        </span>
      )}
    </div>
  );
}
