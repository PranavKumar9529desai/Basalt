/**
 * Emitted-chunk graph: parse, cycle detection, and policy checks.
 *
 * Pure apart from `parseEmittedGraph`'s directory reads: the policy checker
 * and Tarjan SCC pass operate on the parsed graph values only, so fixture
 * graphs exercise the same code the emitted-bundle assertions run.
 *
 * Chunk-name normalization strips exactly one trailing content-hash
 * segment: the final `-<8 base64url chars>` before `.js`
 * (`app-shared-AbC12345.js` -> `app-shared`,
 * `architectureDiagram-5GKGNRK7-CZMU8MR9.js` ->
 * `architectureDiagram-5GKGNRK7`). The inner segment of double-hashed
 * vendor chunks is emitted by the upstream prebundled dist, not by this
 * build, so it survives rebuilds unchanged and stays part of the name.
 * Two emitted files can share a normalized name (automatic chunks named
 * after the same entry module); SCC member sets are sets of normalized
 * names, so such duplicates collapse to one member.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export interface EmittedGraph {
  /** Sorted `.js` basenames present in the assets directory. */
  files: string[];
  /** Static import targets per file, in emitted-file order. */
  edges: ReadonlyMap<string, readonly string[]>;
  /** Entry chunk basename, taken from the HTML script tag. */
  entry: string;
  /** Byte size per file. */
  sizes: ReadonlyMap<string, number>;
}

export interface ChunkGraphPolicy {
  /** Prefixes reachable files in the entry closure must never start with. */
  entryForbiddenPrefixes: readonly string[];
  /** [source prefix, forbidden prefix] pairs checked over static closures. */
  forbiddenPairs: ReadonlyArray<readonly [string, string]>;
  /**
   * [source normalized name, forbidden normalized name] pairs checked over
   * static closures without substring/prefix collisions (e.g. `search` vs
   * `search-label`).
   */
  forbiddenChunkNames?: ReadonlyArray<readonly [string, string]>;
  /** Per-band byte ceilings over files starting with `<band>-`. */
  bandCeilings: ReadonlyArray<readonly [string, number]>;
  /** Ceiling for the entry chunk size; omitted means unchecked. */
  entryByteCeiling?: number;
  /**
   * Known cycles as exact normalized member sets. A current cycle equal
   * to a baseline set passes, a strict subset passes with a hint, and a
   * strict superset or any unmatched cycle fails.
   */
  sccBaseline: readonly (readonly string[])[];
}

export type ChunkGraphDiagnosticKind =
  | "entry-forbidden"
  | "forbidden-pair"
  | "band-ceiling"
  | "entry-ceiling"
  | "missing-target"
  | "scc-new"
  | "scc-grown"
  | "scc-shrunk"
  | "scc-baseline-missing";

export interface ChunkGraphDiagnostic {
  severity: "error" | "hint";
  kind: ChunkGraphDiagnosticKind;
  message: string;
  /** Normalized SCC members, for cycle diagnostics. */
  members?: string[];
  /** Entry/source-reachable chain behind the diagnostic, when relevant. */
  chain?: string;
}

const ENTRY_SCRIPT = /src="\.\/(assets\/index-[A-Za-z0-9_-]+\.js)"/;
const HASH_SUFFIX = /-[A-Za-z0-9_-]{8}$/;

/** Module-id matcher for React runtime packages forbidden in eager chunks. */
export const EAGER_FORBIDDEN_REACT_MODULE_RE =
  /[\\/]node_modules[\\/](?:react|react-dom|scheduler|@ui-sdk[\\/]react)(?:[\\/]|$)/;

/** Bundle chunk shape inspected by the eager-chunk zero-React gate. */
export interface BundleChunkLike {
  readonly type: string;
  readonly fileName: string;
  readonly isEntry?: boolean;
  readonly imports?: readonly string[];
  readonly moduleIds?: readonly string[];
}

export interface EagerReactViolation {
  readonly entry: string;
  readonly chunk: string;
  readonly reason: "forbidden-prefix" | "react-module";
  readonly detail: string;
  readonly chain: string;
}

/**
 * Walk every static import closure starting at `chunk.isEntry` and report any
 * forbidden vendor/React chunk prefix or React-bearing `moduleId`.
 */
export function findEagerClosureViolations(
  bundle: Readonly<Record<string, BundleChunkLike>>,
  forbiddenPrefixes: readonly RegExp[],
): EagerReactViolation[] {
  const violations: EagerReactViolation[] = [];
  for (const entryChunk of Object.values(bundle)) {
    if (entryChunk.type !== "chunk" || !entryChunk.isEntry) continue;
    const parent = new Map<string, string | null>([[entryChunk.fileName, null]]);
    const queue = [entryChunk.fileName];
    while (queue.length > 0) {
      const currentName = queue.shift() ?? "";
      const current = bundle[currentName];
      if (!current || current.type !== "chunk") continue;
      const chain = chainOf(parent, currentName);
      if (currentName !== entryChunk.fileName) {
        const matched = forbiddenPrefixes.find((pat) => pat.test(currentName));
        if (matched) {
          violations.push({
            entry: entryChunk.fileName,
            chunk: currentName,
            reason: "forbidden-prefix",
            detail: String(matched),
            chain,
          });
        }
      }
      for (const moduleId of current.moduleIds ?? []) {
        if (EAGER_FORBIDDEN_REACT_MODULE_RE.test(moduleId)) {
          violations.push({
            entry: entryChunk.fileName,
            chunk: currentName,
            reason: "react-module",
            detail: moduleId,
            chain,
          });
          break;
        }
      }
      for (const target of current.imports ?? []) {
        if (!parent.has(target)) {
          parent.set(target, currentName);
          queue.push(target);
        }
      }
    }
  }
  return violations;
}

/** Strip directory, `.js`, and one trailing content-hash segment. */
export function normalizeChunkName(file: string): string {
  const base = (file.split(/[\\/]/).pop() ?? file).replace(/\.js$/, "");
  return base.replace(HASH_SUFFIX, "");
}

/** Static-edge targets in one emitted chunk (binding and bare imports). */
export function staticImportTargets(code: string): string[] {
  const targets: string[] = [];
  for (const match of code.matchAll(/from"\.\/([^"]+\.js)"/g)) {
    targets.push(match[1] ?? "");
  }
  for (const match of code.matchAll(/(?<![\w.])import"\.\/([^"]+\.js)"/g)) {
    targets.push(match[1] ?? "");
  }
  return targets;
}

export function parseEmittedGraph(
  assetsDir: string,
  html: string,
): EmittedGraph {
  const entryMatch = html.match(ENTRY_SCRIPT)?.[1];
  if (!entryMatch) {
    throw new Error("emitted graph: HTML entry script not found");
  }
  const files = readdirSync(assetsDir)
    .filter((name) => name.endsWith(".js"))
    .sort();
  const edges = new Map<string, string[]>();
  const sizes = new Map<string, number>();
  for (const file of files) {
    const filePath = path.join(assetsDir, file);
    edges.set(file, staticImportTargets(readFileSync(filePath, "utf8")));
    sizes.set(file, statSync(filePath).size);
  }
  return { files, edges, entry: path.basename(entryMatch), sizes };
}

/**
 * Tarjan SCCs over the emitted static edges (iterative; edges to files
 * absent from the graph are ignored). Every component is returned,
 * singletons included; a cycle is a component of size > 1 or a self-loop.
 * Components and their members are sorted for deterministic output.
 */
export function stronglyConnectedComponents(graph: EmittedGraph): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];
  let nextIndex = 0;

  for (const root of graph.files) {
    if (index.has(root)) continue;
    const frames: Array<{ node: string; child: number }> = [
      { node: root, child: 0 },
    ];
    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      if (!frame) break;
      const { node } = frame;
      if (frame.child === 0) {
        index.set(node, nextIndex);
        low.set(node, nextIndex);
        nextIndex += 1;
        stack.push(node);
        onStack.add(node);
      }
      const successors = graph.edges.get(node) ?? [];
      if (frame.child < successors.length) {
        const successor = successors[frame.child] ?? "";
        frame.child += 1;
        if (!graph.edges.has(successor)) continue;
        if (!index.has(successor)) {
          frames.push({ node: successor, child: 0 });
        } else if (onStack.has(successor)) {
          low.set(
            node,
            Math.min(low.get(node) ?? 0, index.get(successor) ?? 0),
          );
        }
      } else {
        frames.pop();
        const parent = frames[frames.length - 1]?.node;
        if (parent !== undefined) {
          low.set(parent, Math.min(low.get(parent) ?? 0, low.get(node) ?? 0));
        }
        if (low.get(node) === index.get(node)) {
          const component: string[] = [];
          let member = "";
          do {
            member = stack.pop() ?? "";
            onStack.delete(member);
            component.push(member);
          } while (member !== node);
          components.push(component.sort());
        }
      }
    }
  }
  return components.sort((a, b) => (a[0] ?? "").localeCompare(b[0] ?? ""));
}

function isCyclic(graph: EmittedGraph, component: string[]): boolean {
  if (component.length > 1) return true;
  const only = component[0] ?? "";
  return (graph.edges.get(only) ?? []).includes(only);
}

/** Cyclic SCCs mapped to sorted, deduplicated normalized member sets. */
export function normalizedCyclicSccs(graph: EmittedGraph): string[][] {
  return stronglyConnectedComponents(graph)
    .filter((component) => isCyclic(graph, component))
    .map((component) => [...new Set(component.map(normalizeChunkName))].sort())
    .sort((a, b) => a.join("\n").localeCompare(b.join("\n")));
}

interface ClosureWalk {
  /** Discovery-ordered map from reached file to its BFS parent. */
  parent: Map<string, string | null>;
  /** Chains to static targets absent from the graph, in discovery order. */
  missingChains: string[];
}

function chainOf(
  parent: ReadonlyMap<string, string | null>,
  file: string,
): string {
  const chain: string[] = [];
  let current: string | null = file;
  while (current) {
    chain.unshift(current);
    current = parent.get(current) ?? null;
  }
  return chain.join(" <- ");
}

function walkClosure(
  graph: EmittedGraph,
  roots: readonly string[],
  collectMissing: boolean,
): ClosureWalk {
  const parent = new Map<string, string | null>(
    roots.map((root) => [root, null] as const),
  );
  const queue = [...roots];
  const missingChains: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift() ?? "";
    if (!graph.edges.has(current)) {
      if (collectMissing) missingChains.push(chainOf(parent, current));
      continue;
    }
    for (const target of graph.edges.get(current) ?? []) {
      if (!parent.has(target)) {
        parent.set(target, current);
        queue.push(target);
      }
    }
  }
  return { parent, missingChains };
}

function firstWithPrefix(
  parent: ReadonlyMap<string, string | null>,
  prefix: string,
): string | undefined {
  for (const file of parent.keys()) {
    if (file.startsWith(prefix)) return file;
  }
  return undefined;
}

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}

function isStrictSubset(
  a: ReadonlySet<string>,
  b: ReadonlySet<string>,
): boolean {
  if (a.size >= b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}

function formatMembers(members: readonly string[]): string {
  return `[${members.join(", ")}]`;
}

export function checkChunkGraph(
  graph: EmittedGraph,
  policy: ChunkGraphPolicy,
): ChunkGraphDiagnostic[] {
  const diagnostics: ChunkGraphDiagnostic[] = [];

  if (policy.entryByteCeiling !== undefined) {
    const entrySize = graph.sizes.get(graph.entry) ?? 0;
    if (entrySize > policy.entryByteCeiling) {
      diagnostics.push({
        severity: "error",
        kind: "entry-ceiling",
        message: `entry chunk ${graph.entry} is ${entrySize} bytes (ceiling ${policy.entryByteCeiling})`,
      });
    }
  }

  const entryClosure = walkClosure(graph, [graph.entry], true);
  for (const chain of entryClosure.missingChains) {
    diagnostics.push({
      severity: "error",
      kind: "missing-target",
      message: `missing static target: ${chain}`,
      chain,
    });
  }
  for (const prefix of policy.entryForbiddenPrefixes) {
    const offender = firstWithPrefix(entryClosure.parent, prefix);
    if (offender !== undefined) {
      const chain = chainOf(entryClosure.parent, offender);
      diagnostics.push({
        severity: "error",
        kind: "entry-forbidden",
        message: `static chain to ${prefix}: ${chain}`,
        chain,
      });
    }
  }

  for (const [fromPrefix, toPrefix] of policy.forbiddenPairs) {
    const sources = graph.files.filter((file) => file.startsWith(fromPrefix));
    if (sources.length === 0) continue;
    const closure = walkClosure(graph, sources, false);
    const offender = firstWithPrefix(closure.parent, toPrefix);
    if (offender !== undefined) {
      const chain = chainOf(closure.parent, offender);
      diagnostics.push({
        severity: "error",
        kind: "forbidden-pair",
        message: `static chain ${fromPrefix} -> ${toPrefix}: ${chain}`,
        chain,
      });
    }
  }

  for (const [fromName, toName] of policy.forbiddenChunkNames ?? []) {
    const sources = graph.files.filter(
      (file) => normalizeChunkName(file) === fromName,
    );
    if (sources.length === 0) continue;
    const closure = walkClosure(graph, sources, false);
    let offender: string | undefined;
    for (const file of closure.parent.keys()) {
      if (normalizeChunkName(file) === toName) {
        offender = file;
        break;
      }
    }
    if (offender !== undefined) {
      const chain = chainOf(closure.parent, offender);
      diagnostics.push({
        severity: "error",
        kind: "forbidden-pair",
        message: `static chain ${fromName} -> ${toName}: ${chain}`,
        chain,
      });
    }
  }

  for (const [band, ceiling] of policy.bandCeilings) {
    const bandFiles = graph.files.filter((file) => file.startsWith(`${band}-`));
    const total = bandFiles.reduce(
      (sum, file) => sum + (graph.sizes.get(file) ?? 0),
      0,
    );
    if (total > ceiling) {
      diagnostics.push({
        severity: "error",
        kind: "band-ceiling",
        message: `band ${band} (${bandFiles.join(", ")}) is ${total} bytes (ceiling ${ceiling})`,
      });
    }
  }

  const baseline = policy.sccBaseline.map((members) => new Set(members));
  const accounted = new Set<number>();
  for (const members of normalizedCyclicSccs(graph)) {
    const current = new Set(members);
    const exact = baseline.findIndex((set) => setsEqual(current, set));
    if (exact >= 0) {
      accounted.add(exact);
      continue;
    }
    const shrunkFrom = baseline.findIndex((set) =>
      isStrictSubset(current, set),
    );
    if (shrunkFrom >= 0) {
      accounted.add(shrunkFrom);
      diagnostics.push({
        severity: "hint",
        kind: "scc-shrunk",
        message: `chunk cycle shrunk vs baseline ${formatMembers([...(baseline[shrunkFrom] ?? [])].sort())}: now ${formatMembers(members)}`,
        members,
      });
      continue;
    }
    const grewFrom = baseline.findIndex((set) => isStrictSubset(set, current));
    if (grewFrom >= 0) {
      accounted.add(grewFrom);
      diagnostics.push({
        severity: "error",
        kind: "scc-grown",
        message: `chunk cycle grew vs baseline ${formatMembers([...(baseline[grewFrom] ?? [])].sort())}: now ${formatMembers(members)}`,
        members,
      });
      continue;
    }
    diagnostics.push({
      severity: "error",
      kind: "scc-new",
      message: `new chunk cycle: ${formatMembers(members)}`,
      members,
    });
  }
  baseline.forEach((set, baselineIndex) => {
    if (!accounted.has(baselineIndex)) {
      const members = [...set].sort();
      diagnostics.push({
        severity: "hint",
        kind: "scc-baseline-missing",
        message: `baseline chunk cycle no longer present: ${formatMembers(members)}`,
        members,
      });
    }
  });

  return diagnostics;
}
