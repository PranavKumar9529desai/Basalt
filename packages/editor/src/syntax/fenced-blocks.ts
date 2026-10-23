import type { BlockContext, Line, MarkdownConfig } from "@lezer/markdown";

/**
 * Typed fenced blocks for Basalt's own block languages.
 *
 * Obsidian users write block queries with plain fenced code — ```` ```tasks ````,
 * ```` ```dql ````, ```` ```mermaid ```` — so the source syntax must stay
 * exactly the CommonMark fence. But those tags are Basalt *block languages*,
 * not code: riding the generic `FencedCode` node forced every consumer to
 * re-regex the info string (the DQL / mermaid / tasks widgets each carried
 * their own language table). This config makes the parser the single
 * authority: a fence whose info tag is one of the registered block-language
 * tags parses into a typed block node — `TasksQuery`, `DqlQuery`, `Mermaid`,
 * or a plugin's node — with the SAME span, shape, and in-editor behavior as
 * the base `FencedCode` node.
 *
 * The mapping is the extension point. Built-in tags live in
 * `basaltFencedBlockTags` (source rows); plugins add tags at runtime via
 * `registerFencedBlockTag(tag, nodeName)` — the merged map builds the ONE
 * tagged-fence parser via `createFencedBlocksExtension(allFencedBlockTags())`
 * inside `createBasaltGrammar()`, so a new block language needs no new regex
 * anywhere (```` ```kanban ````, ADR-042, is one register call + a widget
 * manifest that matches its typed node).
 *
 * Any tag outside the mapping falls through to the base `FencedCode` parser
 * (backtick AND tilde) untouched, so ```` ```js ```` keeps its built-in node.
 * Only backtick fences are claimed: tilde fences (Vim/Docusaurus sources)
 * never mapped to a Basalt widget even before this change, and keeping that
 * behavior means zero surprises for documents using `~~~`.
 */
/** Built-in fence info tags → typed node names (source rows, ADR-026). */
export const basaltFencedBlockTags: Readonly<Record<string, string>> = {
  tasks: "TasksQuery",
  task: "TasksQuery",
  dql: "DqlQuery",
  dataview: "DqlQuery",
  mermaid: "Mermaid",
};

/**
 * Plugin-contributed fence tags → typed node names, registered at runtime via
 * `registerFencedBlockTag`. Module-global registry: the single grammar is
 * built per editor creation (`createBasaltGrammar()`), so plugins register
 * before creating editors (Obsidian `enable()` lifecycle).
 * ponytail: global registry, not per-editor facets — fine while plugin
 * registration happens at app boot; per-editor isolation is the upgrade path
 * if tests ever need it.
 */
const contributedTags = new Map<string, string>();
/** Refcounted node names (two tags may share one node name, as tasks/task do). */
const contributedNodeNames = new Map<string, number>();

function addNodeName(name: string): void {
  contributedNodeNames.set(name, (contributedNodeNames.get(name) ?? 0) + 1);
}

function removeNodeName(name: string): void {
  const count = (contributedNodeNames.get(name) ?? 0) - 1;
  if (count <= 0) contributedNodeNames.delete(name);
  else contributedNodeNames.set(name, count);
}

/** Register a plugin block language: fence info `tag` parses to typed `nodeName`. */
export function registerFencedBlockTag(tag: string, nodeName: string): void {
  const key = tag.trim().toLowerCase();
  const existing = contributedTags.get(key);
  if (existing === nodeName) return;
  if (existing !== undefined) removeNodeName(existing);
  contributedTags.set(key, nodeName);
  addNodeName(nodeName);
}

/** Remove a plugin block language (test cleanup / plugin disable). */
export function unregisterFencedBlockTag(tag: string): void {
  const key = tag.trim().toLowerCase();
  const name = contributedTags.get(key);
  if (name === undefined) return;
  contributedTags.delete(key);
  removeNodeName(name);
}

/** The full tag → node map (built-ins + plugin contributions). */
export function allFencedBlockTags(): Record<string, string> {
  return { ...basaltFencedBlockTags, ...Object.fromEntries(contributedTags) };
}

/** Every typed node name the parser can emit (built-ins + contributions). */
export const BASALT_FENCED_BLOCK_NODES: ReadonlySet<string> = new Set(
  Object.values(basaltFencedBlockTags),
);

/** True for the typed node names (`TasksQuery`, `DqlQuery`, `Mermaid`, …). */
export function isBasaltFencedBlockNode(name: string): boolean {
  return BASALT_FENCED_BLOCK_NODES.has(name) || contributedNodeNames.has(name);
}

/** True when `tag` is a fence info tag claiming a (built-in or plugin) block language. */
export function isBasaltFenceTag(tag: string): boolean {
  const key = tag.trim().toLowerCase();
  return (
    Object.prototype.hasOwnProperty.call(basaltFencedBlockTags, key) ||
    contributedTags.has(key)
  );
}

const space = (ch: number): boolean => ch === 32 || ch === 9;

/** Mirror of @lezer/markdown's internal `isFencedCode(line)` helper. */
function fenceEndAt(text: string, pos: number, ch: number): number {
  if (ch !== 96 && ch !== 126) return -1;
  let i = pos + 1;
  while (i < text.length && text.charCodeAt(i) === ch) i++;
  if (i - pos < 3) return -1;
  if (ch === 96) {
    for (let k = i; k < text.length; k++) {
      if (text.charCodeAt(k) === 96) return -1;
    }
  }
  return i;
}

function skipSpaceBack(text: string, i: number, to: number): number {
  while (i > to && space(text.charCodeAt(i - 1))) i--;
  return i;
}

/** @lezer/markdown's `Line.depth` is runtime-public but untyped (used by the
 *  package's own default parsers); surface it so the loop below can mirror
 *  the base `FencedCode` continuation condition. */
type FenceLine = Line & { depth: number };

/**
 * Build the ONE tagged-fence MarkdownConfig from a tag → nodeName map.
 * `createBasaltGrammar()` calls this with the merged (built-in + plugin) map,
 * so plugin node names are declared (`defineNodes`) and plugin tags are parsed
 * with the same parser body — no new grammar per plugin.
 */
export function createFencedBlocksExtension(
  tags: Readonly<Record<string, string>>,
): MarkdownConfig {
  const parser = {
    name: "BasaltTaggedFencedBlock",
    before: "FencedCode",
    // Mirrors the base FencedCode eager block parser, but finishes the block
    // with the typed node name instead of FencedCode when the info tag is a
    // block language. Returns false (fall through to FencedCode) for
    // any fence this parser must not claim.
    parse(cx: BlockContext, line: Line): boolean {
      const ch = line.next;
      if (ch !== 96) return false; // only backtick fences become Basalt blocks
      const fenceEnd = fenceEndAt(line.text, line.pos, ch);
      if (fenceEnd < 0) return false;

      const infoFrom = line.skipSpace(fenceEnd);
      const infoTo = skipSpaceBack(line.text, line.text.length, infoFrom);
      const tag =
        infoFrom < infoTo
          ? line.text.slice(infoFrom, infoTo).toLowerCase()
          : "";
      const nodeName = tags[tag];
      if (!nodeName) return false;

      const from = cx.lineStart + line.pos;
      const fenceLen = fenceEnd - line.pos;
      const fl = line as FenceLine;

      // Consume body lines to the closing fence (or EOF) — same loop as the
      // base FencedCode parser, minus the CodeMark/CodeText collection (the
      // widget replaces the whole block; raw mode shows the plain doc text).
      // `nextLine()` is the loop CONDITION, exactly as in the base parser: it
      // returns false at EOF without advancing, so an unclosed fence must end
      // the walk here. Using it only as the update expression (the old shape)
      // spun forever on a fence that runs to the end of the document.
      while (cx.nextLine() && fl.depth >= cx.depth) {
        let i = fl.pos;
        if (fl.indent - fl.baseIndent < 4) {
          while (i < fl.text.length && fl.text.charCodeAt(i) === ch) i++;
        }
        if (i - fl.pos >= fenceLen && fl.skipSpace(i) === fl.text.length) {
          cx.nextLine(); // advance past the closing fence
          break;
        }
      }

      cx.addElement(cx.elt(nodeName, from, cx.prevLineEnd()));
      return true;
    },
  };
  return {
    defineNodes: [...new Set(Object.values(tags))].map((name) => ({
      name,
      block: true,
    })),
    parseBlock: [parser],
  };
}

/** Base-tags instance (built-ins only) — kept for compatibility; the grammar
 * builder folds the full map via `createFencedBlocksExtension(allFencedBlockTags())`. */
export const taggedFencedBlocksExtension: MarkdownConfig =
  createFencedBlocksExtension(basaltFencedBlockTags);
