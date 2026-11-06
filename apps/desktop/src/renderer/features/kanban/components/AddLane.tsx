/**
 * "+ New lane" — trailing affordance after the last lane. Collapsed button
 * state mirrors AddCardInput: click → inline input, Enter/blur commits,
 * Escape cancels. Focus granted via a ref effect (house rule: no
 * `autoFocus` attribute).
 */

import { useEffect, useRef, useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";

export interface AddLaneProps {
  onAdd: (title: string) => void;
  laneWidth: number;
}

export function AddLane({ onAdd, laneWidth }: AddLaneProps) {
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
      <div
        style={{ width: laneWidth }}
        className="flex h-full shrink-0 items-start justify-center border-r border-t border-[var(--sat-layout-border)] pt-2"
      >
        <Button
          type="button"
          variant="sat-ghost"
          onClick={() => setEditing(true)}
          className="h-8 justify-start gap-1 text-[var(--sat-type-lg)] font-normal"
        >
          <span className="text-[var(--sat-accent-primary)]">+</span>
          New lane
        </Button>
      </div>
    );
  }

  return (
    <div
      style={{ width: laneWidth }}
      className="flex h-full shrink-0 items-start justify-center border-r border-t border-[var(--sat-layout-border)] p-2"
    >
      <Input
        ref={inputRef}
        value={draft}
        placeholder="Lane title…"
        aria-label="New lane title"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            setDraft("");
            setEditing(false);
          }
        }}
        onBlur={commit}
        className="border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] text-[var(--sat-type-lg)] text-[var(--sat-text-primary)] outline-hidden placeholder:text-[var(--sat-text-secondary)] focus-visible:ring-0"
      />
    </div>
  );
}
