import { useCallback, useEffect, useRef } from "react";
import type { FileNode } from "./types";
import { Input } from "../ui/input";

interface InlineEditInputProps {
  node: FileNode;
  onCommitEdit?: (node: FileNode, newName: string) => void;
  onCancelEdit?: (node: FileNode) => void;
}

export function InlineEditInput({
  node,
  onCommitEdit,
  onCancelEdit,
}: InlineEditInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const committedRef = useRef(false);

  useEffect(() => {
    // Auto-focus and select all text when the input mounts
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, []);

  const commit = useCallback(
    (value: string) => {
      if (committedRef.current) return; // prevent double-fire
      committedRef.current = true;
      const trimmed = value.trim();
      if (trimmed && onCommitEdit) {
        onCommitEdit(node, trimmed);
      } else if (onCancelEdit) {
        onCancelEdit(node);
      }
    },
    [node, onCommitEdit, onCancelEdit],
  );

  const cancel = useCallback(() => {
    if (committedRef.current) return;
    committedRef.current = true;
    if (onCancelEdit) onCancelEdit(node);
  }, [node, onCancelEdit]);

  return (
    <Input
      ref={inputRef}
      className="flex-1 min-w-0 h-[18px] px-1 sat-type-body leading-4 bg-transparent border border-[var(--sat-accent-primary)] rounded-xs text-[var(--sat-text-primary)] outline-hidden focus:outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--sat-accent-primary)] focus-visible:border-[var(--sat-accent-primary)] shadow-none placeholder:text-[var(--sat-text-muted)]"
      aria-label={`Rename "${node.name}"`}
      defaultValue={node.name}
      placeholder={node.isFolder ? "Folder name" : "Note title"}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit(e.currentTarget.value);
        }
        if (e.key === "Escape") {
          e.preventDefault();
          cancel();
        }
        // Stop propagation so tree keyboard nav doesn't interfere
        e.stopPropagation();
      }}
      onBlur={(e) => {
        commit(e.currentTarget.value);
      }}
      onClick={(e) => e.stopPropagation()}
    />
  );
}
