import { dirname, stemOf } from "@workspace/ui";
import { segmentsOf } from "@workspace/utils";
import type { FlatTreeNode, LinkTarget } from "../types";

/**
 * High-performance, immutable O(1) index over vault tree nodes.
 *
 * Replaces O(N) array scans and repetitive 25k Map allocations across the app
 * (findLinkTarget, openNote routing, FileExplorer auto-reveal) with pre-indexed
 * O(1) Map lookups.
 *
 * Constructed once on binary tree reception in ~3ms for 25k nodes; memory footprint
 * is ~4MB in V8.
 */
export class VaultTreeIndex {
  private constructor(
    readonly nodes: readonly FlatTreeNode[],
    readonly byPath: ReadonlyMap<string, FlatTreeNode>,
    private readonly byPathLower: ReadonlyMap<string, FlatTreeNode>,
    private readonly notesByNameLower: ReadonlyMap<string, FlatTreeNode | FlatTreeNode[]>,
    private readonly foldersByNameLower: ReadonlyMap<string, FlatTreeNode | FlatTreeNode[]>,
  ) {}

  static empty(): VaultTreeIndex {
    return new VaultTreeIndex([], new Map(), new Map(), new Map(), new Map());
  }

  static from(nodes: readonly FlatTreeNode[]): VaultTreeIndex {
    const byPath = new Map<string, FlatTreeNode>();
    const byPathLower = new Map<string, FlatTreeNode>();
    const notesByNameLower = new Map<string, FlatTreeNode | FlatTreeNode[]>();
    const foldersByNameLower = new Map<string, FlatTreeNode | FlatTreeNode[]>();

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      byPath.set(node.path, node);
      const lowerPath = node.path.toLowerCase();
      byPathLower.set(lowerPath, node);

      const lowerName = node.name.toLowerCase();
      if (node.kind === "folder") {
        const existing = foldersByNameLower.get(lowerName);
        if (!existing) {
          foldersByNameLower.set(lowerName, node);
        } else if (Array.isArray(existing)) {
          existing.push(node);
        } else {
          foldersByNameLower.set(lowerName, [existing, node]);
        }
      } else {
        // Index files by both full name (todo.md) and stem (todo)
        const stem = stemOf(node.name).toLowerCase();
        const keys = stem !== lowerName ? [lowerName, stem] : [lowerName];
        for (const key of keys) {
          const existing = notesByNameLower.get(key);
          if (!existing) {
            notesByNameLower.set(key, node);
          } else if (Array.isArray(existing)) {
            existing.push(node);
          } else {
            notesByNameLower.set(key, [existing, node]);
          }
        }
      }
    }

    return new VaultTreeIndex(
      nodes,
      byPath,
      byPathLower,
      notesByNameLower,
      foldersByNameLower,
    );
  }

  getByPath(path: string): FlatTreeNode | undefined {
    return this.byPath.get(path);
  }

  getByPathLower(path: string): FlatTreeNode | undefined {
    return this.byPathLower.get(path.toLowerCase());
  }

  isKnownPath(path: string): boolean {
    return this.byPath.has(path);
  }

  /**
   * Resolve a wikilink or path reference in O(1) matching Obsidian resolution:
   * 1. Explicit folder paths ("folder/")
   * 2. Direct path matches ("folder/note" or "folder/note.md")
   * 3. Bare note name matches ("note" or "note.md")
   * 4. Folder name fallback ("folder")
   */
  findLinkTarget(name: string, sourcePath?: string): LinkTarget | undefined {
    const raw = name.split("#")[0]!.split("|")[0]!.trim();
    if (!raw) return undefined;
    const wanted = raw.toLowerCase();

    const isExplicitFolder = wanted.endsWith("/");
    const folderTarget = isExplicitFolder ? wanted.slice(0, -1) : wanted;
    const markdown = wanted.endsWith(".md") ? wanted : `${wanted}.md`;

    if (!isExplicitFolder) {
      // 1. Direct path lookup (e.g. "folder/note.md" or "folder/note")
      const direct = this.byPathLower.get(wanted) ?? this.byPathLower.get(markdown);
      if (direct && direct.kind === "file") {
        return { type: "note", path: direct.path, name: direct.name };
      }

      // 2. Bare name lookup (e.g. "note" or "note.md")
      const match = this.notesByNameLower.get(wanted);
      if (match) {
        const note = Array.isArray(match)
          ? disambiguateByProximity(match, sourcePath)
          : match;
        return { type: "note", path: note.path, name: note.name };
      }
    }

    // 3. Folder lookup (by path or name)
    const directFolder = this.byPathLower.get(folderTarget);
    if (directFolder && directFolder.kind === "folder") {
      return { type: "folder", path: directFolder.path, name: directFolder.name };
    }

    const folderMatch = this.foldersByNameLower.get(folderTarget);
    if (folderMatch) {
      const folder = Array.isArray(folderMatch)
        ? disambiguateByProximity(folderMatch, sourcePath)
        : folderMatch;
      return { type: "folder", path: folder.path, name: folder.name };
    }

    return undefined;
  }
}

/** Disambiguate multiple notes with the same stem by directory proximity to the source file */
function disambiguateByProximity(
  candidates: FlatTreeNode[],
  sourcePath?: string,
): FlatTreeNode {
  if (!sourcePath || candidates.length === 1) return candidates[0]!;
  const sourceDir = dirname(sourcePath);
  const sourceDepth = Math.max(0, segmentsOf(sourcePath).length - 1);

  let best = candidates[0]!;
  let bestScore = -1;

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i]!;
    const candidateDir = dirname(candidate.path);

    let score = 0;
    if (candidateDir === sourceDir) {
      score = 1000;
    } else if (
      sourceDir &&
      candidateDir &&
      (sourceDir === candidateDir ||
        sourceDir.startsWith(candidateDir + "/") ||
        candidateDir.startsWith(sourceDir + "/"))
    ) {
      score = 500 - Math.abs(candidate.depth - sourceDepth);
    } else {
      score = 100 - candidate.depth;
    }

    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return best;
}
