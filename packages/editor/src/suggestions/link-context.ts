import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

/** The link span around a caret, split into the replacement segments the
 *  target and subpath providers own. Positions are absolute document offsets. */
export interface WikilinkContext {
  readonly open: number;
  readonly close: number | null;
  readonly inner: string;
  readonly caret: number;
  /** Which segment the caret is editing. */
  readonly stage: "target" | "subpath";
  readonly target: string;
  readonly targetFrom: number;
  readonly targetTo: number;
  readonly query: string;
  readonly subpath: string | null;
  readonly subpathFrom: number;
  readonly subpathTo: number;
  readonly subpathQuery: string;
  readonly alias: string | null;
}

/** Node families where `[[` is literal source text, not a link trigger. */
const BLOCKED_NODE =
  /^(?:FencedCode|CodeBlock|InlineCode|InlineMath|BlockMath|YAMLFrontMatter|Frontmatter|HTMLBlock|HTMLTag)$/;

/** Suppress picker triggers inside code, math and frontmatter. */
export function isWikilinkSuggestionBlocked(
  state: EditorState,
  pos: number,
): boolean {
  let node = syntaxTree(state).resolveInner(pos, -1);
  while (node) {
    if (BLOCKED_NODE.test(node.name)) return true;
    node = node.parent as typeof node;
  }
  return false;
}

/** Find the `[[...]]` span containing `pos` on its line and split target,
 *  subpath and alias at the caret. Null when the caret is not in link syntax,
 *  inside an alias, or inside code/math/frontmatter. */
export function wikilinkContextAt(
  state: EditorState,
  pos: number,
): WikilinkContext | null {
  if (isWikilinkSuggestionBlocked(state, pos)) return null;
  const line = state.doc.lineAt(pos);
  const before = line.text.slice(0, pos - line.from);
  const openIndex = before.lastIndexOf("[[");
  if (openIndex < 0) return null;
  if (before.slice(openIndex + 2).includes("]]")) return null;

  const open = line.from + openIndex;
  const after = line.text.slice(pos - line.from);
  const closeIndex = after.indexOf("]]");
  const close = closeIndex >= 0 ? pos + closeIndex : null;
  const inner = state.doc.sliceString(open + 2, close ?? pos);
  const caret = pos - (open + 2);
  const pipeIndex = inner.indexOf("|");
  const alias = pipeIndex >= 0 ? inner.slice(pipeIndex + 1) : null;
  if (pipeIndex >= 0 && caret > pipeIndex) return null;

  const hashIndex = inner.indexOf("#");
  const subpath =
    hashIndex >= 0
      ? inner.slice(hashIndex + 1, pipeIndex >= 0 ? pipeIndex : inner.length)
      : null;
  const targetEndRel =
    hashIndex >= 0 ? hashIndex : pipeIndex >= 0 ? pipeIndex : inner.length;
  if (hashIndex >= 0 && caret >= hashIndex) {
    const subpathFromRel = hashIndex + 1;
    const subpathToRel = pipeIndex >= 0 ? pipeIndex : inner.length;
    const rawQuery = inner.slice(subpathFromRel, Math.min(caret, subpathToRel));
    return {
      open,
      close,
      inner,
      caret,
      stage: "subpath",
      target: inner.slice(0, hashIndex),
      targetFrom: open + 2,
      targetTo: open + 2 + hashIndex,
      query: inner.slice(0, Math.min(caret, hashIndex)),
      subpath,
      subpathFrom: open + 2 + subpathFromRel,
      subpathTo: open + 2 + subpathToRel,
      subpathQuery: rawQuery.replace(/^\^/, "").toLowerCase(),
      alias,
    };
  }

  return {
    open,
    close,
    inner,
    caret,
    stage: "target",
    target: inner.slice(0, targetEndRel),
    targetFrom: open + 2,
    targetTo: open + 2 + targetEndRel,
    query: inner.slice(0, Math.min(caret, targetEndRel)),
    subpath,
    subpathFrom: open + 2,
    subpathTo: open + 2,
    subpathQuery: "",
    alias,
  };
}
