import { dirname, stemOf } from "@workspace/ui";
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

function folderTail(path: string, count: number): string {
  const folder = dirname(path);
  if (!folder) return "";
  const segments = folder.split("/").filter(Boolean);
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
    for (const path of group) {
      if (!dirname(path)) continue;
      const segmentCount = dirname(path).split("/").filter(Boolean).length;
      for (let count = 1; count <= segmentCount; count += 1) {
        const candidate = folderTail(path, count);
        const unique = group.every((other) => {
          if (other === path) return true;
          if (!dirname(other)) return true;
          return folderTail(other, count) !== candidate;
        });
        if (unique) {
          result.set(path, candidate);
          break;
        }
      }
    }
  }
  return result;
}
