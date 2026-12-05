import { expectSuccess, queries } from "@workspace/platform";
import {
  classifyCanvasTextLines,
  type CanvasPreviewFileCard,
  type CanvasPreviewScene,
  type CanvasTextLine,
} from "./preview-scene";

const MAX_CACHE_ENTRIES = 200;
const MAX_NOTE_LINES = 12;
const COMPACT_MAX_NOTE_FETCHES = 4;
const FULL_MAX_NOTE_FETCHES = 10;
const MIN_LEGIBLE_CARD_WIDTH_PX = 48;
const MIN_LEGIBLE_CARD_HEIGHT_PX = 36;

export interface CanvasNoteTarget {
  file: string;
  resolvedPath: string;
}

/**
 * Select the most legible `.md` `file` cards in a scene for bounded preview
 * loading. Skips simplified (`> 80` node) canvases and tiny illegible boxes.
 */
export function selectCanvasNoteTargets(
  scene: CanvasPreviewScene,
  variant: "compact" | "full",
  resolvePath: (filePath: string) => string | null,
): CanvasNoteTarget[] {
  if (scene.simplified) return [];
  const cap =
    variant === "compact" ? COMPACT_MAX_NOTE_FETCHES : FULL_MAX_NOTE_FETCHES;

  const candidates = scene.cards
    .filter(
      (card): card is CanvasPreviewFileCard =>
        card.kind === "file" &&
        card.mediaKind === "note" &&
        card.width * scene.scale >= MIN_LEGIBLE_CARD_WIDTH_PX &&
        card.height * scene.scale >= MIN_LEGIBLE_CARD_HEIGHT_PX,
    )
    .sort((a, b) => b.width * b.height - a.width * a.height);

  const seen = new Set<string>();
  const targets: CanvasNoteTarget[] = [];
  for (const card of candidates) {
    if (targets.length >= cap) break;
    if (seen.has(card.file)) continue;
    const resolvedPath = resolvePath(card.file);
    if (!resolvedPath) continue;
    seen.add(card.file);
    targets.push({ file: card.file, resolvedPath });
  }
  return targets;
}

const noteLineCache = new Map<string, CanvasTextLine[]>();

function setCachedLines(path: string, lines: CanvasTextLine[]): void {
  if (noteLineCache.has(path)) {
    noteLineCache.delete(path);
  } else if (noteLineCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = noteLineCache.keys().next().value;
    if (oldest !== undefined) noteLineCache.delete(oldest);
  }
  noteLineCache.set(path, lines);
}

export function getCachedCanvasNoteMap(
  targets: CanvasNoteTarget[],
): Record<string, CanvasTextLine[]> {
  const result: Record<string, CanvasTextLine[]> = {};
  for (const target of targets) {
    const cached = noteLineCache.get(target.resolvedPath);
    if (cached) {
      result[target.file] = cached;
    }
  }
  return result;
}

export async function loadCanvasNoteLines(
  targets: CanvasNoteTarget[],
  readNote: (path: string) => Promise<string> = (path) =>
    queries.open_note({ path }).then(expectSuccess),
): Promise<Record<string, CanvasTextLine[]>> {
  const result = getCachedCanvasNoteMap(targets);
  const missing = targets.filter((t) => !noteLineCache.has(t.resolvedPath));
  if (missing.length === 0) return result;

  const uniquePaths = Array.from(new Set(missing.map((t) => t.resolvedPath)));
  await Promise.all(
    uniquePaths.map(async (resolvedPath) => {
      try {
        const content = await readNote(resolvedPath);
        setCachedLines(
          resolvedPath,
          classifyCanvasTextLines(content, MAX_NOTE_LINES),
        );
      } catch {
        setCachedLines(resolvedPath, []);
      }
    }),
  );

  for (const target of missing) {
    const cached = noteLineCache.get(target.resolvedPath);
    if (cached && cached.length > 0) {
      result[target.file] = cached;
    }
  }
  return result;
}
