import { dirname } from "@workspace/utils";
import type { SubpathWasmExports } from "@workspace/editor/types";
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
 * One canonical link lookup, decoded from the Rust rules in
 * `basalt_types::link_key` through the WASM seam.
 */
export interface LinkLookup {
  /** Case-preserving canonical target text (alias/anchor dropped). */
  text: string;
  /** Lowercase lookup key the tree's `linkKeys` are indexed by. */
  key: string;
  /** What the link selects: the source note, an exact path, or a bare key. */
  scope: "source" | "exact" | "key";
  /** Case-preserving path the link names (source note for `source`). */
  path: string;
}

/** The canonical link rules the tree index consumes. Implemented once in
 *  Rust and installed at boot; this interface is only the seam. */
export interface LinkKeyRules {
  lookup(raw: string, sourcePath?: string): LinkLookup | null;
  compare(
    sourcePath: string,
    a: { path: string; rank: number },
    b: { path: string; rank: number },
  ): number;
}

let linkKeyRules: LinkKeyRules | null = null;

/** Install the canonical rules (boot) or clear them (tests, teardown). */
export function setLinkKeyRules(rules: LinkKeyRules | null): void {
  linkKeyRules = rules;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface WasmBuffer {
  ptr: number;
  len: number;
}

function writeInput(ex: SubpathWasmExports, text: string): WasmBuffer | null {
  const bytes = encoder.encode(text);
  const ptr = ex.fm_alloc(bytes.length);
  if (ptr === 0) return null;
  new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
  return { ptr, len: bytes.length };
}

function writeSelector(ex: SubpathWasmExports, text: string): WasmBuffer | null {
  const bytes = encoder.encode(text);
  const ptr = ex.wl_alloc_selector(bytes.length);
  if (ptr === 0) return null;
  new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
  return { ptr, len: bytes.length };
}

function readResult<T>(ex: SubpathWasmExports): T | null {
  const len = ex.fm_len();
  if (!len) return null;
  // Re-read the buffer: the wasm call may have grown memory.
  return JSON.parse(
    decoder.decode(new Uint8Array(ex.memory.buffer, ex.fm_ptr(), len)),
  ) as T;
}

/**
 * Marshal the canonical link rules out of the editor WASM artifact. Every rule
 * (normalization, scoping, relative paths, candidate ordering) stays in Rust;
 * this adapter only moves strings across the C ABI.
 */
export function createLinkKeyRules(ex: SubpathWasmExports): LinkKeyRules {
  // A trapped instance is unusable: short-circuit until a successful WASM
  // (re)init installs a fresh adapter, instead of throwing a RuntimeError out
  // of every findLinkTarget caller.
  let broken = false;
  const guard = <T>(fallback: T, run: () => T): T => {
    if (broken) return fallback;
    try {
      return run();
    } catch (err) {
      broken = true;
      console.error("[link-rules] WASM call failed:", err);
      return fallback;
    }
  };
  return {
    lookup(raw, sourcePath) {
      return guard<LinkLookup | null>(null, () => {
        const input = writeInput(ex, raw);
        if (!input) return null;
        const source = writeSelector(ex, sourcePath ?? "");
        if (!source) return null;
        const len = ex.wl_link_lookup(input.ptr, input.len, source.ptr, source.len);
        return len > 0 ? readResult<LinkLookup>(ex) : null;
      });
    },
    compare(sourcePath, a, b) {
      return guard(0, () => {
        const input = writeInput(ex, sourcePath);
        if (!input) return 0;
        const selector = writeSelector(
          ex,
          JSON.stringify([a.path, a.rank, b.path, b.rank]),
        );
        if (!selector) return 0;
        const len = ex.wl_compare_candidates(
          input.ptr,
          input.len,
          selector.ptr,
          selector.len,
        );
        return len > 0 ? (readResult<number>(ex) ?? 0) : 0;
      });
    },
  };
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
 * `a.md`, …) arrives with the tree from Rust (`linkKeys`, BTRE v4), and the
 * text normalization/scoping/ordering rules come from the same Rust source
 * through the WASM seam. This class never strips extensions, never appends `.md`, and never derives a stem.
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
   * The Rust rules normalize the target (`|alias` and `#anchor` dropped,
   * escaped pipe and NBSP repaired, NFC, internal `\` as `/`, lowercased) and
   * scope it: an empty target names the source note, `./`/`../` resolve
   * against its folder, `/` is vault-root exact with no suffix fallback.
   * Multiple files answering one spelling are disambiguated by the canonical
   * Rust candidate order (directory proximity, then shortest path).
   */
  findLinkTarget(name: string, sourcePath?: string): LinkTarget | undefined {
    const lookup = linkKeyRules?.lookup(name, sourcePath);
    if (!lookup) return undefined;
    if (lookup.scope === "source") {
      const source = sourcePath ? this.byPath.get(sourcePath) : undefined;
      return source ? toLinkTarget(source) : undefined;
    }
    const candidates = this.byLinkKey.get(lookup.key);
    if (!candidates || candidates.length === 0) return undefined;
    const eligible =
      lookup.scope === "exact"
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
 * Resolve a raw link query into the note path to create: canonical target
 * text, source-relative/root scoping, and the same-folder parent decision
 * (relative and root targets are already scoped, so they are not
 * re-parented). `null` when the query names nothing creatable. The caller owns
 * writing the final `.md` name.
 */
export function resolveCreationTarget(
  raw: string,
  sourcePath: string | undefined,
  sameFolder: boolean,
): { path: string; parent: string | null } | null {
  const lookup = linkKeyRules?.lookup(raw, sourcePath);
  const path = lookup?.path.trim() ?? "";
  if (!lookup || !lookup.text || !path) return null;
  // `.`/`..`/`dir/` name a folder, not a note.
  if (
    lookup.text.endsWith("/") ||
    lookup.text === "." ||
    lookup.text === ".."
  ) {
    return null;
  }
  if (
    /[<>:"|?*]/.test(path) ||
    path.split("/").some((segment) => segment === ".." || segment === ".")
  ) {
    return null;
  }
  return {
    path,
    parent:
      lookup.scope !== "exact" && sameFolder && sourcePath
        ? dirname(sourcePath) || null
        : null,
  };
}

function disambiguateByProximity(
  candidates: readonly LinkCandidate[],
  sourcePath?: string,
): FlatTreeNode {
  if (!sourcePath || candidates.length === 1) return candidates[0]!.node;
  const rules = linkKeyRules;
  if (!rules) return candidates[0]!.node;
  let best = candidates[0]!;
  for (const candidate of candidates) {
    if (
      rules.compare(
        sourcePath,
        { path: candidate.node.path, rank: candidate.rank },
        { path: best.node.path, rank: best.rank },
      ) < 0
    )
      best = candidate;
  }
  return best.node;
}
