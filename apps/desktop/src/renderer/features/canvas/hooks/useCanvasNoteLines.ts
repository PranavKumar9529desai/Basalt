import { useEffect, useState } from "react";
import {
  getCachedDocumentPreview,
  getDocumentPreviewRevision,
  loadDocumentPreview,
  previewCacheKey,
  subscribeDocumentPreviewInvalidation,
  type ViewServices,
} from "@workspace/views";
import {
  classifyCanvasTextLines,
  type CanvasNoteTarget,
  type CanvasTextLine,
} from "../lib/preview-scene";

const MAX_NOTE_LINES = 12;

function readCachedNoteMap(
  targets: CanvasNoteTarget[],
): Record<string, CanvasTextLine[]> {
  const result: Record<string, CanvasTextLine[]> = {};
  for (const target of targets) {
    const key = previewCacheKey(
      target.resolvedPath,
      getDocumentPreviewRevision(target.resolvedPath),
    );
    const cached = getCachedDocumentPreview(key);
    if (cached && !cached.isEmpty && cached.truncatedBody) {
      result[target.file] = classifyCanvasTextLines(
        cached.truncatedBody,
        MAX_NOTE_LINES,
      );
    }
  }
  return result;
}

/**
 * Loads and caches markdown note excerpts for legible `file` cards via
 * `@workspace/views`'s shared preview cache (with vault/file invalidation).
 */
export function useCanvasNoteLines(
  targets: CanvasNoteTarget[],
  services: ViewServices | null,
): Record<string, CanvasTextLine[]> {
  const [revision, setRevision] = useState(0);
  const [noteLines, setNoteLines] = useState<Record<string, CanvasTextLine[]>>(
    () => readCachedNoteMap(targets),
  );

  useEffect(() => {
    return subscribeDocumentPreviewInvalidation(() => {
      setRevision((prev) => prev + 1);
    });
  }, []);

  useEffect(() => {
    const cached = readCachedNoteMap(targets);
    setNoteLines(cached);

    const missing = targets.filter((t) => !(t.file in cached));
    if (missing.length === 0 || !services?.readPreviewText) return;

    let cancelled = false;
    void Promise.all(
      missing.map(async (target) => {
        const version = getDocumentPreviewRevision(target.resolvedPath);
        const loaded = await loadDocumentPreview({
          path: target.resolvedPath,
          version,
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
      const next = { ...cached };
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
  }, [targets, services, revision]);

  return noteLines;
}
