import { useEffect, useState } from "react";
import { loadDocumentPreview } from "@workspace/ui/components/preview";
import {
  classifyCanvasTextLines,
  type CanvasNoteTarget,
  type CanvasTextLine,
} from "../lib/preview-scene";

const MAX_NOTE_LINES = 12;

/**
 * Loads markdown note excerpts for legible `file` cards directly via
 * `loadDocumentPreview` (fresh Rust-backed reads, local component state).
 */
export interface CanvasNotePreviewServices {
  readPreviewText?: (path: string) => Promise<string>;
}

export function useCanvasNoteLines(
  targets: CanvasNoteTarget[],
  services: CanvasNotePreviewServices | null,
): Record<string, CanvasTextLine[]> {
  const [noteLines, setNoteLines] = useState<Record<string, CanvasTextLine[]>>({});

  useEffect(() => {
    if (targets.length === 0 || !services?.readPreviewText) {
      setNoteLines({});
      return;
    }

    let cancelled = false;
    void Promise.all(
      targets.map(async (target) => {
        const loaded = await loadDocumentPreview({
          path: target.resolvedPath,
          leafKind: "markdown",
          services,
        });
        return {
          file: target.file,
          lines:
            !loaded.isEmpty && loaded.truncatedBody
              ? classifyCanvasTextLines(loaded.truncatedBody, MAX_NOTE_LINES)
              : [],
        };
      }),
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, CanvasTextLine[]> = {};
      for (const entry of entries) {
        if (entry.lines.length > 0) {
          next[entry.file] = entry.lines;
        }
      }
      setNoteLines(next);
    });

    return () => {
      cancelled = true;
    };
  }, [targets, services]);

  return noteLines;
}
