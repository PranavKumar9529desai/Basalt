import type {
  BlockContext,
  LeafBlock,
  LeafBlockParser,
  Line,
  MarkdownConfig,
} from "@lezer/markdown";

/** `MarkdownParser` slots that are runtime-public but untyped. */
interface MarkdownParserSlots {
  readonly blockNames: readonly string[];
  readonly leafBlockParsers: ReadonlyArray<
    ((cx: BlockContext, leaf: LeafBlock) => LeafBlockParser | null) | undefined
  >;
}

/** The built-in setext parser class, read from a throwaway instance so the
 *  guard can recognize it inside `leaf.parsers` (instances expose no name).
 *  Read from the parser actually running, not from a module-level base: a
 *  second copy of the language package would have a different class. */
function setextParserPrototype(
  cx: BlockContext,
  leaf: LeafBlock,
): object | null {
  const parser = (cx as unknown as { parser: MarkdownParserSlots }).parser;
  const slot = parser.blockNames.indexOf("SetextHeading");
  const probe =
    slot >= 0 ? parser.leafBlockParsers[slot]?.(cx, leaf) : null;
  return probe ? Object.getPrototypeOf(probe) : null;
}

const EQUALS = 61;
const SPACE = 32;
const TAB = 9;

/** @lezer/markdown's `Line.depth` is runtime-public but untyped, like
 *  `Line.depth` in fenced-blocks.ts. */
type LeafLine = Line & { depth: number };

/**
 * Mirrors @lezer/markdown's underline scan, narrowed to exactly `==`: same
 * indentation and nesting gates, two `=` and nothing else (spaces allowed).
 */
function isDoubleEqualsUnderline(line: LeafLine, cx: BlockContext): boolean {
  if (line.next !== EQUALS) return false;
  if (line.depth < cx.depth) return false;
  if (line.indent >= line.baseIndent + 4) return false;
  let end = line.pos + 1;
  while (end < line.text.length && line.text.charCodeAt(end) === EQUALS) end++;
  if (end - line.pos !== 2) return false;
  for (let i = end; i < line.text.length; i++) {
    const ch = line.text.charCodeAt(i);
    if (ch !== SPACE && ch !== TAB) return false;
  }
  return true;
}

class SetextGuardLeaf implements LeafBlockParser {
  private removed: { index: number; parser: LeafBlockParser } | null = null;

  constructor(private readonly setextPrototype: object) {}

  nextLine(cx: BlockContext, line: LeafLine, leaf: LeafBlock): boolean {
    // The removed parser is restored for the next line: a later `===` in the
    // same paragraph must still underline it.
    if (this.removed) {
      leaf.parsers.splice(this.removed.index, 0, this.removed.parser);
      this.removed = null;
    }
    if (!isDoubleEqualsUnderline(line, cx)) return false;
    const at = leaf.parsers.findIndex(
      (parser) => Object.getPrototypeOf(parser) === this.setextPrototype,
    );
    if (at < 0) return false;
    // The line is a highlight marker, not an underline: the paragraph goes on.
    this.removed = { index: at, parser: leaf.parsers[at] };
    leaf.parsers.splice(at, 1);
    return false;
  }

  finish(): boolean {
    return false;
  }
}

/**
 * A raw line holding nothing but the highlight delimiter (`==`) — the one
 * underline form the guard rejects. The outline and subpath scans read raw
 * text instead of parser nodes, so they share this predicate.
 */
export function isHighlightOnlyUnderline(text: string): boolean {
  return /^\s{0,3}==[ \t]*$/.test(text);
}

/**
 * `==` is Basalt's highlight delimiter and, under a paragraph, a CommonMark
 * setext H1 underline (spec §4.3) — a stranded closing pair used to promote
 * the paragraph above to a heading with no `#`. This leaf parser keeps a line
 * of exactly `==` as paragraph text; `=` and `===`+ keep their setext meaning.
 *
 * Dropping the built-in parser from the leaf for one line, rather than
 * replacing the named `SetextHeading` slot, keeps the horizontal-rule
 * precedence check working: it looks up the built-in factory by identity.
 */
export const setextHeadingGuard: MarkdownConfig = {
  parseBlock: [
    {
      name: "HighlightSetextGuard",
      before: "SetextHeading",
      leaf(cx, leaf) {
        const parserPrototype = setextParserPrototype(cx, leaf);
        return parserPrototype ? new SetextGuardLeaf(parserPrototype) : null;
      },
    },
  ],
};
