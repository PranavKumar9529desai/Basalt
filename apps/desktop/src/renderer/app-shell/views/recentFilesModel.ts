import { dirname, segmentsOf, stemOf } from "@workspace/ui";
import type { ViewRegistryService } from "@workspace/app-api";

export type RecentFilesViewsLike = Pick<
  ViewRegistryService,
  "get" | "viewTypeForPath"
>;

export function isRecentFilePath(path: string): boolean {
  return (
    Boolean(path) &&
    !path.startsWith("folder://") &&
    !path.startsWith("view://")
  );
}

export function recentGlyph(
  path: string,
  views?: RecentFilesViewsLike | null,
): string {
  const viewType = views?.viewTypeForPath(path);
  const glyph = viewType ? views?.get(viewType)?.glyph : undefined;
  return glyph ?? "file-text";
}

function tail(segments: readonly string[], count: number): string {
  return segments.slice(-count).join("/");
}

export function buildDisambiguators(
  paths: readonly string[],
): Map<string, string> {
  const byTitle = new Map<string, string[]>();
  for (const path of paths) {
    const title = stemOf(path);
    const group = byTitle.get(title);
    if (group) group.push(path);
    else byTitle.set(title, [path]);
  }
  const result = new Map<string, string>();
  for (const group of byTitle.values()) {
    if (group.length < 2) continue;
    const entries = group.map((path) => ({
      path,
      segments: segmentsOf(dirname(path)),
    }));
    for (const entry of entries) {
      if (entry.segments.length === 0) continue;
      for (let count = 1; count <= entry.segments.length; count += 1) {
        const candidate = tail(entry.segments, count);
        const unique = entries.every(
          (other) =>
            other.path === entry.path ||
            other.segments.length === 0 ||
            tail(other.segments, count) !== candidate,
        );
        if (unique) {
          result.set(entry.path, candidate);
          break;
        }
      }
    }
  }
  return result;
}
