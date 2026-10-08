import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { type LeafTabInfo, type RenameResult } from "@workspace/views";
import { useRenameSignalStore } from "../features/editor";

interface LeafHeaderTitleProps {
  tab: LeafTabInfo;
  nameStem: string;
  displayTitle: string;
  /** Shell gates rename off for graph + markdown (markdown owns its own InlineTitle). */
  canEdit: boolean;
  renameNote?: (info: { id: string; path: string }, next: string) => Promise<RenameResult>;
}

/** Centered leaf title that doubles as the inline rename surface (F2 / click). */
export function LeafHeaderTitle({
  tab,
  nameStem,
  displayTitle,
  canEdit,
  renameNote,
}: LeafHeaderTitleProps) {
// Inline title rename for file-backed leaves. Shell gates canEdit (off
  // for graph + markdown — markdown owns its InlineTitle, so one F2 never
  // opens two editors). Commit mirrors InlineTitle: Enter commits, Esc
  // cancels, blur commits when changed.
  const [mode, setMode] = useState<"display" | "edit">("display");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const sourceStemRef = useRef("");
  const lastAutoEditId = useRef<string | null>(null);

  const startEdit = (stem: string) => {
    sourceStemRef.current = stem;
    setValue(stem);
    setError(null);
    setMode("edit");
  };

  // Creation-time rename intent, once per tab id.
  useEffect(() => {
    if (!canEdit) return;
    if (tab.renameOnOpen && lastAutoEditId.current !== tab.id) {
      lastAutoEditId.current = tab.id;
      startEdit(nameStem);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id, canEdit]);

  // External rename intent (F2 / ⋮ menu) — a fresh signal has a higher seq
  // than the one observed at mount, so tab switches never re-enter edit mode.
  const mountedEpochRef = useRef(
    useRenameSignalStore.getState().tabId === tab.id
      ? useRenameSignalStore.getState().seq
      : 0,
  );
  const renameEpoch = useRenameSignalStore((s) =>
    s.tabId === tab.id ? s.seq : 0,
  );
  useEffect(() => {
    if (!canEdit) return;
    if (renameEpoch > mountedEpochRef.current) {
      mountedEpochRef.current = renameEpoch;
      startEdit(nameStem);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renameEpoch, canEdit]);

  // Select-all whenever the input enters edit mode.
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

  const commit = async () => {
    if (pending || !renameNote) return;
    const next = value.trim();
    if (!next) {
      setError("name cannot be empty");
      inputRef.current?.select();
      return;
    }
    if (next === sourceStemRef.current) {
      exitEdit();
      return;
    }
    setPending(true);
    const result = await renameNote({ id: tab.id, path: tab.path }, next);
    setPending(false);
    if (result.ok) {
      sourceStemRef.current = next;
      exitEdit();
    } else {
      setError(result.error);
      inputRef.current?.select();
    }
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void commit();
    } else if (e.key === "Escape") {
      exitEdit();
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
  return (
    <>
      {mode === "edit" && canEdit ? (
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
            className="h-6 max-w-[40vw] bg-transparent px-1 py-0 text-center text-sm font-medium"
          />
          {error && (
            <div className="pt-0.5 text-center text-xs text-[var(--sat-state-danger,var(--sat-accent-primary))]">
              {error}
            </div>
          )}
        </div>
      ) : canEdit ? (
        <Button
          type="button"
          variant="ghost"
          onClick={() => startEdit(nameStem)}
          title="Click to rename"
          aria-label={`Rename ${displayTitle}`}
          className="h-auto max-w-full cursor-text truncate border-none bg-transparent p-0 text-sm font-medium text-[var(--sat-text-primary)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
        >
          <span className="truncate">{displayTitle}</span>
        </Button>
      ) : (
        <span className="pointer-events-none truncate text-sm font-medium text-[var(--sat-text-primary)]">
          {displayTitle}
        </span>
      )}
    </>
  );
}
