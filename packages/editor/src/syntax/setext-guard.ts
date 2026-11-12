import { markdownLanguage } from "@codemirror/lang-markdown";
import type {
  BlockContext,
  LeafBlock,
  LeafBlockParser,
  Line,
  MarkdownConfig,
} from "@lezer/markdown";

/**
 * `==` is Basalt's highlight delimiter and, alone on a line under a paragraph,
 * a CommonMark setext H1 underline (spec §4.3). A closing pair stranded by
 * Enter therefore promoted the paragraph above to a heading with no `#`.
 *
 * This guard keeps a line of exactly `==` as ordinary paragraph text; `=` and
 * `===`+ keep their setext meaning. It runs as a leaf parser before
 * `SetextHeading` and drops that parser from the current leaf on an exact `==`
 * line, so the paragraph simply continues through it.
 *
 * Replacing the named `SetextHeading` slot instead would break the
 * horizontal-rule precedence check, which looks up the built-in factory by
 * identity (`isHorizontalRule` in @lezer/markdown).
 */

/** `MarkdownParser` slots that are runtime-public but untyped. */
interface MarkdownParserSlots {
  readonly blockNames: readonly string[];
  readonly leafBlockParsers: ReadonlyArray<
    ((cx: BlockContext, leaf: LeafBlock) => LeafBlockParser | null) | undefined
  >;
}

const baseParser = markdownLanguage.parser as unknown as MarkdownParserSlots;
const setextSlot = baseParser.blockNames.indexOf("SetextHeading");
const baseSetextLeaf =
  setextSlot >= 0 ? baseParser.leafBlockParsers[setextSlot] : undefined;

/** The built-in setext parser class, read from a throwaway instance so the
 *  guard can recognize it inside `leaf.parsers` (instances expose no name). */
let setextPrototype: object | null | undefined;

function setextParserPrototype(
  cx: BlockContext,
  leaf: LeafBlock,
): object | null {
  if (setextPrototype !== undefined) return setextPrototype;
  const probe = baseSetextLeaf?.(cx, leaf);
  const prototype = probe ? Object.getPrototypeOf(probe) : null;
  setextPrototype = prototype;
  return prototype;
}

const EQUALS = 61;
const SPACE = 32;
const TAB = 9;

/** Mirrors @lezer/markdown's underline scan; true only for exactly `==`. */
function isDoubleEqualsUnderline(line: Line): boolean {
  if (line.next !== EQUALS) return false;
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
  constructor(private readonly setextPrototype: object) {}

  nextLine(_cx: BlockContext, line: Line, leaf: LeafBlock): boolean {
    if (!isDoubleEqualsUnderline(line)) return false;
    const at = leaf.parsers.findIndex(
      (parser) => Object.getPrototypeOf(parser) === this.setextPrototype,
    );
    if (at < 0) return false;
    // The line is a highlight marker, not an underline: the paragraph goes on.
    leaf.parsers.splice(at, 1);
    return false;
  }

  finish(): boolean {
    return false;
  }
}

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
