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
 * authority: a fence whose info tag is one of `basaltFencedBlockTags` parses
 * into a typed block node — `TasksQuery`, `DqlQuery`, `Mermaid` — with the
 * SAME span, shape, and in-editor behavior as the base `FencedCode` node.
 *
 * The mapping is the extension point: adding a new Basalt block syntax (e.g.
 * ```` ```kanban ````, ADR-050) is one row here plus a widget manifest that
 * matches its typed node — no new regex anywhere.
 *
 * Any tag outside the mapping falls through to the base `FencedCode` parser
 * (backtick AND tilde) untouched, so ```` ```js ```` keeps its built-in node.
 * Only backtick fences are claimed: tilde fences (Vim/Docusaurus sources)
 * never mapped to a Basalt widget even before this change, and keeping that
 * behavior means zero surprises for documents using `~~~`.
 */
export const basaltFencedBlockTags: Readonly<Record<string, string>> = {
  tasks: "TasksQuery",
  task: "TasksQuery",
  dql: "DqlQuery",
  dataview: "DqlQuery",
  mermaid: "Mermaid",
};

/** Every typed node name emitted by the tagged-fenced parser. */
export const BASALT_FENCED_BLOCK_NODES: ReadonlySet<string> = new Set(
  Object.values(basaltFencedBlockTags),
);

/** True for the typed node names (`TasksQuery`, `DqlQuery`, `Mermaid`). */
export function isBasaltFencedBlockNode(name: string): boolean {
  return BASALT_FENCED_BLOCK_NODES.has(name);
}

/** True when `tag` is a fence info tag claiming a Basalt block language. */
export function isBasaltFenceTag(tag: string): boolean {
  return Object.prototype.hasOwnProperty.call(
    basaltFencedBlockTags,
    tag.trim().toLowerCase(),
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

const taggedFencedBlockParser = {
  name: "BasaltTaggedFencedBlock",
  before: "FencedCode",
  // Mirrors the base FencedCode eager block parser, but finishes the block
  // with the typed node name instead of FencedCode when the info tag is a
  // Basalt block language. Returns false (fall through to FencedCode) for
  // any fence this parser must not claim.
  parse(cx: BlockContext, line: Line): boolean {
    const ch = line.next;
    if (ch !== 96) return false; // only backtick fences become Basalt blocks
    const fenceEnd = fenceEndAt(line.text, line.pos, ch);
    if (fenceEnd < 0) return false;

    const infoFrom = line.skipSpace(fenceEnd);
    const infoTo = skipSpaceBack(line.text, line.text.length, infoFrom);
    const tag =
      infoFrom < infoTo ? line.text.slice(infoFrom, infoTo).toLowerCase() : "";
    const nodeName = basaltFencedBlockTags[tag];
    if (!nodeName) return false;

    const from = cx.lineStart + line.pos;
    const fenceLen = fenceEnd - line.pos;
    const fl = line as FenceLine;

    // Consume body lines to the closing fence (or EOF) — same loop as the
    // base FencedCode parser, minus the CodeMark/CodeText collection (the
    // widget replaces the whole block; raw mode shows the plain doc text).
    for (cx.nextLine(); fl.depth >= cx.depth; cx.nextLine()) {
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

/**
 * The MarkdownConfig declaring the typed Basalt block nodes + the tagged-fence
 * parser. Folded into the one grammar by `createBasaltGrammar()`. Same file is
 * the source of the node-name/tag helper predicates above, so consumers never
 * re-derive language tags.
 */
export const taggedFencedBlocksExtension: MarkdownConfig = {
  defineNodes: [
    { name: "TasksQuery", block: true },
    { name: "DqlQuery", block: true },
    { name: "Mermaid", block: true },
  ],
  parseBlock: [taggedFencedBlockParser],
};
