import { dirname, segmentsOf } from "@workspace/utils";
import type { FlatTreeNode, LinkTarget } from "../types";

/** A node that claims a link key, with the rank Rust assigned to that key. */
interface LinkCandidate {
  node: FlatTreeNode;
  rank: number;
}

/**
 * Highest rank that still spells the whole vault path
 * (`LinkRank::PathWithoutExtension`). Name and tail ranks cannot answer a
 * vault-root (`/…`) or source-relative (`./`, `../`) lookup.
 */
const EXACT_PATH_MAX_RANK = 1;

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
    private readonly byLinkKey: ReadonlyMap<string, LinkCandidate[]>,
  ) {}

  static empty(): VaultTreeIndex {
    return new VaultTreeIndex([], new Map(), new Map());
  }

  static from(nodes: readonly FlatTreeNode[]): VaultTreeIndex {
    const byPath = new Map<string, FlatTreeNode>();
    const byLinkKey = new Map<string, LinkCandidate[]>();

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      byPath.set(node.path, node);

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

    return new VaultTreeIndex(nodes, byPath, byLinkKey);
  }

  getByPath(path: string): FlatTreeNode | undefined {
    return this.byPath.get(path);
  }

  isKnownPath(path: string): boolean {
    return this.byPath.has(path);
  }

  /**
   * Resolve a wikilink or path reference.
   *
   * The target is normalized to a lookup key (`|alias` and `#anchor` dropped,
   * escaped pipe and NBSP repaired, NFC, lowercased — the same normalization
   * Rust applies) and matched against the spellings carried by the tree.
   * `sourcePath` scopes the lookup: an empty target names the source note,
   * `./`/`../` resolve against its folder, `/` is vault-root exact with no
   * suffix fallback, and multiple files answering one spelling are
   * disambiguated by directory proximity, then shortest path.
   */
  findLinkTarget(name: string, sourcePath?: string): LinkTarget | undefined {
    const key = normalizeLinkKey(name);
    if (!key) {
      const source = sourcePath ? this.byPath.get(sourcePath) : undefined;
      return source ? toLinkTarget(source) : undefined;
    }
    const scoped = scopeLinkKey(key, sourcePath);
    const candidates = this.byLinkKey.get(scoped.key);
    if (!candidates || candidates.length === 0) return undefined;
    const eligible = scoped.exact
      ? candidates.filter((candidate) => candidate.rank <= EXACT_PATH_MAX_RANK)
      : candidates;
    if (eligible.length === 0) return undefined;
    const node =
      eligible.length === 1
        ? eligible[0]!.node
        : disambiguateByProximity(eligible, sourcePath);
    return toLinkTarget(node);
  }
}

function toLinkTarget(node: FlatTreeNode): LinkTarget {
  return {
    type: node.kind === "folder" ? "folder" : "note",
    path: node.path,
    name: node.name,
  };
}

/**
 * Normalize raw link text into the lookup-key form: NFC, NBSP as space, trim,
 * drop the `|alias` (and the `\` escaping it), then the `#anchor`, lowercase.
 * Mirrors `basalt_types::link_key::normalize_link_target`; the extension
 * knowledge that used to live beside this function now lives only in Rust, in
 * the keys the tree ships.
 */
export function normalizeLinkKey(raw: string): string {
  const canonical = raw.normalize("NFC").replace(/\u00a0/g, " ").trim();
  const aliasEnd = canonical.indexOf("|");
  let target = (aliasEnd === -1 ? canonical : canonical.slice(0, aliasEnd)).trim();
  if (target.endsWith("\\")) target = target.slice(0, -1);
  const anchor = target.indexOf("#");
  if (anchor !== -1) target = target.slice(0, anchor);
  return target.trim().toLowerCase();
}

interface ScopedKey {
  key: string;
  /** Only whole-path spellings may answer (vault-root or relative). */
  exact: boolean;
}

/**
 * Map a normalized link onto the key the tree indexes. The scoping rules are
 * Rust's (`basalt_types::link_key::link_lookup`); this only applies the source
 * path the renderer already knows.
 */
function scopeLinkKey(key: string, sourcePath?: string): ScopedKey {
  if (key.startsWith("/")) {
    return { key: key.replace(/^\/+/, ""), exact: true };
  }
  const relative =
    key === "." || key === ".." || key.startsWith("./") || key.startsWith("../");
  if (relative && sourcePath) {
    return { key: relativePathFrom(sourcePath, key), exact: true };
  }
  return { key, exact: false };
}

function relativePathFrom(sourcePath: string, target: string): string {
  const segments = segmentsOf(sourcePath).slice(0, -1);
  for (const part of target.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") segments.pop();
    else segments.push(part);
  }
  let resolved = segments.join("/");
  if (target.endsWith("/") && resolved) resolved += "/";
  return resolved.toLowerCase();
}

/** Proximity class, best first: same folder, ancestor, descendant, elsewhere. */
type ProximityClass = 0 | 1 | 2 | 3;

function dirDepth(dir: string): number {
  return dir ? segmentsOf(dir).length : 0;
}

function isAncestorDir(ancestor: string, of: string): boolean {
  if (ancestor === of) return true;
  if (!ancestor) return true;
  return of.startsWith(ancestor + "/");
}

function proximity(
  sourcePath: string,
  candidatePath: string,
): [ProximityClass, number] {
  const sourceDir = dirname(sourcePath);
  const candidateDir = dirname(candidatePath);
  if (sourceDir === candidateDir) return [0, 0];
  const sourceDepth = dirDepth(sourceDir);
  const candidateDepth = dirDepth(candidateDir);
  if (isAncestorDir(candidateDir, sourceDir)) {
    return [1, sourceDepth - candidateDepth];
  }
  if (isAncestorDir(sourceDir, candidateDir)) {
    return [2, candidateDepth - sourceDepth];
  }
  return [3, candidateDepth];
}

/** Mirrors `basalt_types::link_key::compare_link_candidates`. */
function compareCandidates(
  sourcePath: string,
  a: LinkCandidate,
  b: LinkCandidate,
): number {
  const [aClass, aDistance] = proximity(sourcePath, a.node.path);
  const [bClass, bDistance] = proximity(sourcePath, b.node.path);
  return (
    aClass - bClass ||
    aDistance - bDistance ||
    a.node.depth - b.node.depth ||
    a.rank - b.rank ||
    (a.node.path < b.node.path ? -1 : a.node.path > b.node.path ? 1 : 0)
  );
}

function disambiguateByProximity(
  candidates: readonly LinkCandidate[],
  sourcePath?: string,
): FlatTreeNode {
  if (!sourcePath || candidates.length === 1) return candidates[0]!.node;
  let best = candidates[0]!;
  for (const candidate of candidates) {
    if (compareCandidates(sourcePath, candidate, best) < 0) best = candidate;
  }
  return best.node;
}
