/**
 * "+ Add a card" — inline shadcn Input below a lane's cards. Enter commits,
 * Escape cancels, blur commits. Emits the plain title; the mutation layer
 * attaches the generated block id. Focus is granted via a ref effect (house
 * rule: no `autoFocus` attribute).
 */

import { useEffect, useRef, useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";

export interface AddCardInputProps {
  onAdd: (title: string) => void;
  laneTitle?: string;
}

export function AddCardInput({ onAdd, laneTitle }: AddCardInputProps) {
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const commit = () => {
    const title = draft.trim();
    if (title) onAdd(title);
    setDraft("");
    setEditing(false);
  };

  if (!editing) {
    return (
      <Button
        type="button"
        variant="sat-ghost"
        onClick={() => setEditing(true)}
        className="h-8 shrink-0 justify-start gap-1 rounded-none px-3 sat-type-body font-normal"
      >
        <span className="text-[var(--sat-accent-primary)]">+</span>
        Add a card
      </Button>
    );
  }

  return (
    <div className="shrink-0 px-2 pb-2">
      <Input
        ref={inputRef}
        value={draft}
        aria-label={laneTitle ? `New card title in "${laneTitle}"` : "New card title"}
        placeholder="Card title…"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            setDraft("");
            setEditing(false);
          }
        }}
        onBlur={commit}
        className="border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] sat-type-body text-[var(--sat-text-primary)] outline-hidden placeholder:text-[var(--sat-text-secondary)] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--sat-accent-primary)]"
      />
    </div>
  );
}
