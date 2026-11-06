import { dirname } from "@workspace/ui";
import { segmentsOf } from "@workspace/utils";
import type { FlatTreeNode, LinkTarget } from "../types";

/** A node that claims a link key, with the rank Rust assigned to that key. */
interface LinkCandidate {
  node: FlatTreeNode;
  rank: number;
}

/**
 * High-performance, immutable O(1) index over vault tree nodes.
 *
 * Replaces O(N) array scans and repetitive 25k Map allocations across the app
 * (findLinkTarget, openNote routing, FileExplorer auto-reveal) with pre-indexed
 * O(1) Map lookups.
 *
 * Link resolution is a lookup, not a rule: every spelling a file answers to
 * (`Record Format.excalidraw` → `Record Format.excalidraw.md`, `notes/a`,
 * `a.md`, …) arrives with the tree from Rust (`linkKeys`, BTRE v4). This class
 * never strips extensions, never appends `.md`, and never derives a stem —
 * that rule lives once, in `basalt_types::link_key`.
 */
export class VaultTreeIndex {
  private constructor(
    readonly nodes: readonly FlatTreeNode[],
    readonly byPath: ReadonlyMap<string, FlatTreeNode>,
    private readonly byPathLower: ReadonlyMap<string, FlatTreeNode>,
    private readonly byLinkKey: ReadonlyMap<string, LinkCandidate[]>,
  ) {}

  static empty(): VaultTreeIndex {
    return new VaultTreeIndex([], new Map(), new Map(), new Map());
  }

  static from(nodes: readonly FlatTreeNode[]): VaultTreeIndex {
    const byPath = new Map<string, FlatTreeNode>();
    const byPathLower = new Map<string, FlatTreeNode>();
    const byLinkKey = new Map<string, LinkCandidate[]>();

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      byPath.set(node.path, node);
      byPathLower.set(node.path.toLowerCase(), node);

      for (const entry of node.linkKeys ?? []) {
        const candidates = byLinkKey.get(entry.key);
        if (candidates) {
          candidates.push({ node, rank: entry.rank });
        } else {
          byLinkKey.set(entry.key, [{ node, rank: entry.rank }]);
        }
      }
    }

    // Best rank first, then shallowest path, then path order — deterministic
    // so a key shared by several files never depends on insertion order.
    for (const candidates of byLinkKey.values()) {
      if (candidates.length > 1) {
        candidates.sort(
          (a, b) =>
            a.rank - b.rank ||
            a.node.depth - b.node.depth ||
            (a.node.path < b.node.path ? -1 : a.node.path > b.node.path ? 1 : 0),
        );
      }
    }

    return new VaultTreeIndex(nodes, byPath, byPathLower, byLinkKey);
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
   * Resolve a wikilink or path reference.
   *
   * The target is normalized to a lookup key (`|alias` and `#anchor` dropped,
   * lowercased — the same normalization Rust applies) and matched against the
   * spellings carried by the tree. Multiple files answering the same spelling
   * are disambiguated by directory proximity to `sourcePath`, then by rank.
   */
  findLinkTarget(name: string, sourcePath?: string): LinkTarget | undefined {
    const key = normalizeLinkKey(name);
    if (!key) return undefined;
    const candidates = this.byLinkKey.get(key);
    if (!candidates || candidates.length === 0) return undefined;

    const node =
      candidates.length === 1
        ? candidates[0]!.node
        : disambiguateByProximity(
            candidates.map((candidate) => candidate.node),
            sourcePath,
          );
    return {
      type: node.kind === "folder" ? "folder" : "note",
      path: node.path,
      name: node.name,
    };
  }
}

/**
 * Normalize raw link text into the lookup-key form: drop the `|alias` and
 * `#anchor` parts, trim, lowercase. Mirrors
 * `basalt_types::link_key::normalize_link_target` — the extension knowledge
 * that used to live beside this function now lives only in Rust, in the keys
 * the tree ships.
 */
export function normalizeLinkKey(raw: string): string {
  const end = raw.search(/[|#]/);
  const target = end === -1 ? raw : raw.slice(0, end);
  return target.replace(/\\/g, "/").trim().toLowerCase();
}

/** Disambiguate multiple notes with the same spelling by directory proximity to the source file */
function disambiguateByProximity(
  candidates: readonly FlatTreeNode[],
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
