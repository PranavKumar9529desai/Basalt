import { Icon } from "@workspace/ui/components/icons";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@workspace/platform";
import type { Suggestion } from "@workspace/platform";
import { basenameWithoutMd, segmentsOf } from "@workspace/ui";
import { Button } from "@workspace/ui/components/ui/button";
import { Dialog, DialogContent } from "@workspace/ui/components/ui/dialog";
import { Input } from "@workspace/ui/components/ui/input";
import { useListKeyboardNav } from "@workspace/utils";

interface NoteSuggestion {
  name: string;
  path: string;
}

interface NotePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (note: { name: string; path: string }) => void;
}

export function NotePickerModal({
  isOpen,
  onClose,
  onSelect,
}: NotePickerModalProps) {
  const [query, setQuery] = useState("");
  const [notes, setNotes] = useState<NoteSuggestion[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const {
    selectedIndex,
    setSelectedIndex,
    reset: resetSelection,
    onKeyDown,
  } =
    useListKeyboardNav({
      items: notes,
      onSelect: (item) => {
        onSelect(item);
        onClose();
      },
    });

  useEffect(() => {
    if (!isOpen) {
      setQuery("");
      resetSelection();
      return;
    }

    let isMounted = true;
    invoke<Suggestion[]>("suggest", {
      query: query.trim(),
      mode: "link",
      limit: 20,
    })
      .then((results) => {
        if (isMounted) {
          setNotes(results || []);
          resetSelection();
        }
      })
      .catch((err) => {
        console.error("Failed to fetch note suggestions:", err);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, query, resetSelection]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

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
        aria-label="Pick note"
        className="flex w-full flex-col overflow-hidden rounded-xl border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-0 shadow-2xl sm:max-w-lg"
      >
        <div className="flex items-center px-4 py-3 border-b border-[var(--sat-layout-border)] gap-2">
          <Icon name="search"
            size={18}
            className="text-[var(--sat-text-muted)] shrink-0"
          />
          <Input
            ref={inputRef}
            type="text"
            className="flex-1 bg-transparent text-[var(--sat-text-primary)] placeholder-[var(--sat-text-muted)] outline-hidden sat-type-body"
            placeholder="Search note to add to canvas..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close"
          >
            <Icon name="x" size={16} />
          </Button>
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5 flex flex-col gap-0.5">
          {notes.length === 0 ? (
            <div className="py-6 text-center sat-type-compact text-[var(--sat-text-muted)]">
              No matching notes found
            </div>
          ) : (
            notes.map((note, index) => {
              const isSelected = index === selectedIndex;
              return (
                <Button
                  key={note.path}
                  type="button"
                  variant="ghost"
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-left sat-type-body transition-colors h-auto ${
                    isSelected
                      ? "bg-accent text-accent-foreground font-medium *:[svg]:text-accent-foreground"
                      : "text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)]"
                  }`}
                  onClick={() => {
                    onSelect(note);
                    onClose();
                  }}
                  onMouseEnter={() => setSelectedIndex(index)}
                >
                  <Icon name="file-text"
                    size={16}
                    className="text-[var(--sat-accent-primary)] shrink-0"
                  />
                  <span className="truncate flex-1">
                    {basenameWithoutMd(note.name)}
                  </span>
                  <span className="sat-type-compact text-[var(--sat-text-muted)] truncate max-w-[140px]">
                    {segmentsOf(note.path).slice(-2).join("/")}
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
