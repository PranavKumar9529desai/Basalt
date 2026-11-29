/**
 * Fold authority: one place that answers "is this line foldable, and to where".
 *
 * Obsidian registers three custom `foldService`s — heading, indentation, and
 * frontmatter — before CodeMirror's syntax-tree fallback, and installs the
 * whole stack only while `foldHeading` or `foldIndent` is on. Basalt keeps
 * that order in one composite service so the tree fallback cannot answer
 * first, and exposes the two settings as a facet both editor modes read.
 */
import {
  Compartment,
  EditorState,
  Facet,
  Prec,
  StateEffect,
  countColumn,
  type Extension,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import {
  frontmatterBounds,
  hasFrontmatterOpener,
} from "@workspace/editor/pure";
import {
  codeFolding,
  foldEffect,
  foldService,
  foldState,
  foldable,
  foldedRanges,
  forceParsing,
  syntaxTree,
  unfoldAll,
  unfoldEffect,
} from "@codemirror/language";

export interface FoldProvider {
  id: string;
  /** Higher runs first. */
  priority: number;
  /** Settings hook; a disabled provider behaves as if it were absent. */
  enabled?(state: EditorState): boolean;
  range(
    state: EditorState,
    lineStart: number,
    lineEnd: number,
  ): { from: number; to: number } | null;
}

/** A line whose fold is owned by a widget (a callout header). Generic fold
 *  chrome must not offer a second control for it. */
export type FoldOwner = (
  state: EditorState,
  lineStart: number,
  lineEnd: number,
) => boolean;

export interface FoldSettings {
  /** `foldHeading`: allow heading sections to fold. */
  foldHeading: boolean;
  /** `foldIndent`: allow indented blocks (lists) to fold. */
  foldIndent: boolean;
}

export const DEFAULT_FOLD_SETTINGS: FoldSettings = Object.freeze({
  foldHeading: true,
  foldIndent: true,
});

export const foldProviderFacet: Facet<FoldProvider, readonly FoldProvider[]> =
  Facet.define<FoldProvider>();

export const foldOwnedFacet: Facet<FoldOwner, readonly FoldOwner[]> =
  Facet.define<FoldOwner>();

/** First value wins, like a single configured extension; absent means both
 *  parity defaults are on. */
export const foldSettingsFacet: Facet<FoldSettings, FoldSettings> =
  Facet.define<FoldSettings, FoldSettings>({
    combine(values) {
      return values.length > 0 ? values[0] : DEFAULT_FOLD_SETTINGS;
    },
  });

/** Lives in the shared extension group so reading mode sees setting changes
 *  too; the edit-only settings compartment would leave reading stale. */
export const foldSettingsCompartment = new Compartment();

export function foldSettingsConfig(settings: FoldSettings): Extension {
  return foldSettingsFacet.of(settings);
}

export function foldSettingsExtensions(settings: FoldSettings): Extension {
  return foldSettingsCompartment.of(foldSettingsConfig(settings));
}

/**
 * A single indented block cannot be allowed to make one viewport scan walk the
 * whole document, so the forward scan stops here. Obsidian has no cap; the
 * divergence is deliberate and observable: a block indented deeper than its
 * start line for more than 2000 lines folds only the first 2000, and the
 * remaining lines stay unfolded.
 */
const MAX_INDENT_SCAN_LINES = 2000;

/** Column of the first non-whitespace character, or -1 for a blank line.
 *  Tabs are counted with the editor's `tabSize`, not as one column. */
function firstNonWhitespaceColumn(state: EditorState, text: string): number {
  const at = text.search(/\S/);
  if (at === -1) return -1;
  return countColumn(text.slice(0, at), state.facet(EditorState.tabSize));
}

const ATX_HEADING = /^\s*(#{1,6})(?:\s|$)/;
const SETEXT_UNDERLINE = /^[=-]+\s*$/;
const HEADING_NODE = /^(?:ATX|Setext)Heading[1-6]$/;

/**
 * True when `line` is a parsed heading. The parser may not have reached the
 * line yet (large or just-edited documents); Obsidian trusts its line scan in
 * that case, and so do we. Once the tree covers the line, a `#` inside a
 * fenced code block or an escaped line is not a heading.
 */
function isParsedHeadingLine(
  state: EditorState,
  line: { from: number; to: number },
  trustUnparsed = true,
): boolean {
  const tree = syntaxTree(state);
  if (tree.length < line.to) return trustUnparsed;
  let node: SyntaxNode | null = tree.resolveInner(line.from, 1);
  for (; node; node = node.parent) {
    if (HEADING_NODE.test(node.type.name)) return true;
  }
  return false;
}

/** Heading level at `line` (1-6), or 0 when the line is not a heading.
 *  Setext underlines are recognised from the following line, as Obsidian's
 *  line scanner does. */
function headingLevelAt(
  state: EditorState,
  line: { number: number; text: string; from: number; to: number },
): number {
  const atx = ATX_HEADING.exec(line.text);
  if (atx && isParsedHeadingLine(state, line)) return atx[1].length;

  if (line.number < state.doc.lines && line.text.trim()) {
    const underline = state.doc.line(line.number + 1);
    const match = SETEXT_UNDERLINE.exec(underline.text);
    if (match && isParsedHeadingLine(state, underline, false)) {
      return match[0][0] === "=" ? 1 : 2;
    }
  }
  return 0;
}

/**
 * Obsidian's heading fold: scan forward from the heading, treating blank
 * lines as body, and stop at the first heading of the same or higher level.
 * It folds `heading.to → lastBodyLine.to`, so the heading line stays visible.
 * This is a line scan, not the stock tree `headerIndent`: it reaches lines the
 * parser has not seen yet and does not truncate at an indented block.
 */
export const headingFold: FoldProvider = {
  id: "heading",
  priority: 10,
  enabled: (state) => state.facet(foldSettingsFacet).foldHeading,
  range(state, lineStart) {
    const line = state.doc.lineAt(lineStart);
    const level = headingLevelAt(state, line);
    if (level === 0) return null;

    let lastTo = line.to;
    for (let number = line.number + 1; number <= state.doc.lines; number++) {
      const next = state.doc.line(number);
      const nextLevel = headingLevelAt(state, next);
      if (nextLevel > 0 && nextLevel <= level) break;
      lastTo = next.to;
    }
    return lastTo === line.to ? null : { from: line.to, to: lastTo };
  },
};

/**
 * Obsidian's indentation fold: the rest of the following block whose lines are
 * indented deeper than this line. Blank lines never end the block — they
 * belong to whichever block surrounds them.
 */
export const indentationFold: FoldProvider = {
  id: "indent",
  priority: 5,
  enabled: (state) => state.facet(foldSettingsFacet).foldIndent,
  range(state, lineStart, lineEnd) {
    const line = state.doc.lineAt(lineStart);
    const base = firstNonWhitespaceColumn(state, line.text);
    if (base < 0) return null;

    let lastTo: number | null = null;
    const stop = Math.min(state.doc.lines, line.number + MAX_INDENT_SCAN_LINES);
    for (let number = line.number + 1; number <= stop; number++) {
      const next = state.doc.line(number);
      const column = firstNonWhitespaceColumn(state, next.text);
      if (column === -1) continue;
      if (column <= base) break;
      lastTo = next.to;
    }
    return lastTo === null ? null : { from: lineEnd, to: lastTo };
  },
};

/**
 * Obsidian's frontmatter fold: `---` on the first non-blank line, folded to the
 * matching closing `---`. An unterminated block is not foldable.
 *
 * The first-non-blank start is a decoration affordance from Obsidian; the
 * shared strict bounds classify the fences and set the fold's end (`...`
 * closes too; padded fences and four dashes are rejected; a closer on the
 * final line yields no range).
 */
export const frontmatterFold: FoldProvider = {
  id: "frontmatter",
  priority: 0,
  enabled: (state) => {
    const settings = state.facet(foldSettingsFacet);
    return settings.foldHeading || settings.foldIndent;
  },
  range(state, lineStart) {
    const line = state.doc.lineAt(lineStart);
    if (!hasFrontmatterOpener(`${line.text}\n`)) return null;
    for (let number = line.number - 1; number > 0; number--) {
      if (state.doc.line(number).text.trim()) return null;
    }
    const rest = state.doc.sliceString(line.from);
    const bounds = frontmatterBounds(rest);
    if (!bounds) return null;
    return { from: line.from, to: line.from + bounds.closeStart + 3 };
  },
};

function compositeFoldService(
  state: EditorState,
  lineStart: number,
  lineEnd: number,
): { from: number; to: number } | null {
  const providers = state.facet(foldProviderFacet);
  const ordered =
    providers.length > 1
      ? [...providers].sort((a, b) => b.priority - a.priority)
      : providers;
  for (const provider of ordered) {
    if (provider.enabled && !provider.enabled(state)) continue;
    const range = provider.range(state, lineStart, lineEnd);
    if (range) return range;
  }
  return null;
}

/** True when a fold owner claims this line's fold affordance. */
export function isFoldOwned(
  state: EditorState,
  lineStart: number,
  lineEnd: number,
): boolean {
  const owners = state.facet(foldOwnedFacet);
  if (owners.length === 0) return false;
  for (const owned of owners) {
    if (owned(state, lineStart, lineEnd)) return true;
  }
  return false;
}

/**
 * The one fold authority for UI and commands.
 *
 * Custom providers are asked first and independently: disabling one leaves a
 * range produced by another intact (a heading line may still fold through the
 * indent provider, and an indented heading body through the heading provider).
 * Only the stock fallback is filtered by settings.
 *
 * `foldable()` still asks the stock `headerIndent` service, which cannot be
 * removed from `markdown()` without forking the language support. Its heading
 * range is filtered here when `foldHeading=false`; its indent-equal range is
 * filtered when `foldIndent=false`. Keybindings and commands below all call
 * this function, so the settings are observable everywhere a user can fold.
 * Owned lines are filtered here too.
 */
export function foldRangeForLine(
  state: EditorState,
  lineStart: number,
  lineEnd: number,
): { from: number; to: number } | null {
  const line = state.doc.lineAt(lineStart);
  const settings = state.facet(foldSettingsFacet);
  // Obsidian removes code folding entirely when both settings are off: even a
  // fenced block or a syntax-tree range is not foldable then.
  if (!settings.foldHeading && !settings.foldIndent) return null;
  if (isFoldOwned(state, lineStart, lineEnd)) return null;

  const custom = compositeFoldService(state, lineStart, lineEnd);
  if (custom) return custom;

  const range = foldable(state, lineStart, lineEnd);
  if (!range) return null;
  // `isParsedHeadingLine` alone reports `true` for a line the parser has not
  // reached yet, which would suppress every tree fallback (fenced code,
  // blockquotes, paragraphs) in the unparsed tail. `headingLevelAt` applies
  // the line scan first, so only actual heading lines are filtered here.
  if (!settings.foldHeading && headingLevelAt(state, line) > 0) {
    return null;
  }
  // `markdown()`'s `headerIndent` fold service cannot be removed, so a
  // disabled indent provider still gets the same range from the syntax tree.
  // Drop a fallback that the indent provider itself would have produced.
  if (!settings.foldIndent) {
    const indent = indentationFold.range(state, lineStart, lineEnd);
    if (indent && indent.from === range.from && indent.to === range.to) {
      return null;
    }
  }
  return range;
}

/** Constant-work indicator probe. Exact ranges remain the responsibility of foldRangeForLine. */
export function isFoldableLine(state: EditorState, lineStart: number): boolean {
  const line = state.doc.lineAt(lineStart);
  const settings = state.facet(foldSettingsFacet);
  if (!settings.foldHeading && !settings.foldIndent) return false;
  if (isFoldOwned(state, line.from, line.to)) return false;
  if (line.text === "---" && line.number === 1) return true;
  if (settings.foldHeading && ATX_HEADING.test(line.text)) return true;
  if (settings.foldHeading && line.number < state.doc.lines) {
    const next = state.doc.line(line.number + 1);
    if (SETEXT_UNDERLINE.test(next.text)) return true;
    if (/^> [^ !\-+\d]/.test(line.text) && next.text.startsWith("> ")) return true;
    const quoteList = /^\s*>\s*([-*+] |\d+\. )/.exec(line.text);
    const nextQuoteIndent = /^\s*>\s(\s*)/.exec(next.text)?.[1].length;
    const quoteIndent = /^\s*>\s(\s*)/.exec(line.text)?.[1].length;
    if (quoteList && nextQuoteIndent !== undefined && nextQuoteIndent > (quoteIndent ?? 0)) return true;
  }
  if (settings.foldIndent && line.number < state.doc.lines) {
    const base = firstNonWhitespaceColumn(state, line.text);
    const next = state.doc.line(line.number + 1);
    return base >= 0 && firstNonWhitespaceColumn(state, next.text) > base;
  }
  return false;
}

/**
 * Fold targets for every line in `[from, to]`: provider-aware, ownership-aware
 * (the composite service runs before the tree fallback), sorted and
 * de-duplicated.
 */
export function collectFoldTargets(
  state: EditorState,
  from: number,
  to: number,
): { from: number; to: number }[] {
  const first = state.doc.lineAt(Math.max(0, Math.min(from, state.doc.length)));
  const last = state.doc.lineAt(Math.max(0, Math.min(to, state.doc.length)));
  const targets = new Map<string, { from: number; to: number }>();

  for (let number = first.number; number <= last.number; number++) {
    const line = state.doc.line(number);
    const range = foldRangeForLine(state, line.from, line.to);
    if (!range) continue;
    targets.set(`${range.from}:${range.to}`, range);
  }

  return [...targets.values()].sort((a, b) => a.from - b.from || a.to - b.to);
}

/**
 * Provider-aware "Fold all". Obsidian replaces the stock command with a
 * scan of every document line, so nested targets fold too: opening an outer
 * range reveals the inner folds in the state they were left in. Force parsing
 * first so headings the tree has not reached still produce their range.
 */
export function foldAllTargets(view: EditorView): boolean {
  forceParsing(view, view.state.doc.length, 5000);
  // `forceParsing` may advance the view's syntax tree; re-read the state.
  const state = view.state;
  const effects: StateEffect<unknown>[] = [];

  for (let number = 1; number <= state.doc.lines; number++) {
    const line = state.doc.line(number);
    const range = foldRangeForLine(state, line.from, line.to);
    if (range) effects.push(foldEffect.of(range));
  }

  if (effects.length === 0) return false;
  if (!state.field(foldState, false)) {
    effects.push(StateEffect.appendConfig.of(codeFolding()));
  }
  view.dispatch({ effects });
  return true;
}

interface FoldTarget {
  from: number;
  to: number;
  depth: number;
}

/** Outline targets with nesting depth in one pass over the sorted ranges. */
function outlineWithDepth(state: EditorState): FoldTarget[] {
  const targets = collectFoldTargets(state, 0, state.doc.length);
  const enclosing: FoldTarget[] = [];
  const withDepth: FoldTarget[] = [];
  for (const range of targets) {
    while (
      enclosing.length > 0 &&
      enclosing[enclosing.length - 1]!.to < range.from
    ) {
      enclosing.pop();
    }
    const target = { ...range, depth: enclosing.length };
    withDepth.push(target);
    enclosing.push(target);
  }
  return withDepth;
}

/** One outline level of fold more/less: the shallowest unfolded or the
 *  deepest folded targets, keeping already-folded sections as they are. */
function foldByDepth(view: EditorView, deeper: boolean): boolean {
  forceParsing(view, view.state.doc.length, 5000);
  const state = view.state;
  const folded = new Set<string>();
  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    folded.add(`${from}:${to}`);
  });
  const candidates = outlineWithDepth(state).filter((range) => {
    const isFolded = folded.has(`${range.from}:${range.to}`);
    return deeper ? !isFolded : isFolded;
  });
  if (candidates.length === 0) return false;

  const depths = candidates.map((range) => range.depth);
  const depth = deeper ? Math.min(...depths) : Math.max(...depths);
  const effects: StateEffect<unknown>[] = candidates
    .filter((range) => range.depth === depth)
    .map((range) =>
      deeper
        ? foldEffect.of({ from: range.from, to: range.to })
        : unfoldEffect.of({ from: range.from, to: range.to }),
    );
  if (deeper && !state.field(foldState, false)) {
    effects.push(StateEffect.appendConfig.of(codeFolding()));
  }
  view.dispatch({ effects });
  return true;
}

/** Fold the shallowest unfolded targets, one outline level per call. */
export function foldMore(view: EditorView): boolean {
  return foldByDepth(view, true);
}

/** Unfold the deepest folded targets, one outline level per call. */
export function foldLess(view: EditorView): boolean {
  return foldByDepth(view, false);
}

/** Unfold ranges whose provider was just turned off. Run beside the settings
 *  reconfigure so a disabled feature cannot keep hiding text. */
export function unfoldDisabledFolds(
  state: EditorState,
  settings: FoldSettings,
): StateEffect<unknown>[] {
  if (settings.foldHeading && settings.foldIndent) return [];
  const effects: StateEffect<unknown>[] = [];

  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    if (!settings.foldHeading && !settings.foldIndent) {
      effects.push(unfoldEffect.of({ from, to }));
      return;
    }

    const line = state.doc.lineAt(from);
    const isHeading = headingLevelAt(state, line) > 0;
    if (!settings.foldHeading && isHeading) {
      // The indent provider may still own this exact range (both providers
      // see the same heading body). Only unfold a range no enabled provider
      // can reproduce.
      const indent = indentationFold.range(state, line.from, line.to);
      if (!indent || indent.from !== from || indent.to !== to) {
        effects.push(unfoldEffect.of({ from, to }));
      }
      return;
    }

    // A heading line's fold belongs to the heading provider while that
    // provider is enabled. An indent-equal heading range is not an indent fold
    // when only `foldIndent` was turned off.
    if (!settings.foldIndent && !isHeading) {
      const indent = indentationFold.range(state, line.from, line.to);
      if (indent && indent.from === from && indent.to === to) {
        effects.push(unfoldEffect.of({ from, to }));
      }
    }
  });

  return effects;
}

interface FoldLineRange {
  from: number;
  to: number;
}

/** The line under each selection head, in document order and de-duplicated
 *  (stock `selectedLines`; a multi-line selection contributes its head only). */
function selectedLines(state: EditorState): number[] {
  const seen = new Set<number>();
  const numbers: number[] = [];
  for (const selection of state.selection.ranges) {
    const number = state.doc.lineAt(selection.head).number;
    if (seen.has(number)) continue;
    seen.add(number);
    numbers.push(number);
  }
  return numbers.sort((a, b) => a - b);
}

/** First folded range overlapping `[from, to]`; the outermost one matches
 *  stock `findFold`. */
function foldedRangeOnLine(
  state: EditorState,
  from: number,
  to: number,
): FoldLineRange | null {
  let found: FoldLineRange | null = null;
  foldedRanges(state).between(from, to, (foldFrom, foldTo) => {
    if (!found || foldFrom < found.from) found = { from: foldFrom, to: foldTo };
  });
  return found;
}

/** First foldable line in any selected range, through the authority provider. */
function firstFoldTargetInSelection(state: EditorState): FoldLineRange | null {
  for (const number of selectedLines(state)) {
    const line = state.doc.line(number);
    const range = foldRangeForLine(state, line.from, line.to);
    if (range) return range;
  }
  return null;
}

function announceFold(
  view: EditorView,
  folded: boolean,
  range: FoldLineRange,
): StateEffect<unknown> {
  const fromLine = view.state.doc.lineAt(range.from).number;
  const toLine = view.state.doc.lineAt(range.to).number;
  return EditorView.announce.of(
    `${folded ? "Folded" : "Unfolded"} lines ${fromLine} to ${toLine}.`,
  );
}

function applyFold(
  view: EditorView,
  folded: boolean,
  range: FoldLineRange,
): true {
  view.dispatch({
    effects: [
      folded ? foldEffect.of(range) : unfoldEffect.of(range),
      announceFold(view, folded, range),
    ],
  });
  return true;
}

/** Fold the first foldable selected line. Mirrors stock `foldCode` but uses
 *  `foldRangeForLine`, so a disabled heading provider cannot be bypassed. */
function foldCodeWithAuthority(view: EditorView): boolean {
  const range = firstFoldTargetInSelection(view.state);
  return range ? applyFold(view, true, range) : false;
}

/** Unfold the first folded range on every selected line (stock `unfoldCode`). */
function unfoldCodeWithAuthority(view: EditorView): boolean {
  const state = view.state;
  const effects: StateEffect<unknown>[] = [];
  const seen = new Set<string>();
  for (const number of selectedLines(state)) {
    const line = state.doc.line(number);
    const folded = foldedRangeOnLine(state, line.from, line.to);
    if (!folded) continue;
    const key = `${folded.from}:${folded.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    effects.push(unfoldEffect.of(folded), announceFold(view, false, folded));
  }
  if (effects.length === 0) return false;
  view.dispatch({ effects });
  return true;
}

/** Indicator click / palette toggle for one line. */
export function toggleFoldAtLine(
  view: EditorView,
  from: number,
  to: number,
): boolean {
  const folded = foldedRangeOnLine(view.state, from, to);
  if (folded) return applyFold(view, false, folded);
  const range = foldRangeForLine(view.state, from, to);
  return range ? applyFold(view, true, range) : false;
}

/** Obsidian's `editor:toggle-fold` command is `unfoldCode || foldCode`:
 *  unfold every selected fold first; only when nothing was folded does it
 *  fold the first foldable selected line. */
export function toggleFoldTargets(view: EditorView): boolean {
  if (unfoldCodeWithAuthority(view)) return true;
  const range = firstFoldTargetInSelection(view.state);
  return range ? applyFold(view, true, range) : false;
}

/** Fold keymap with the same authority as the indicator and palette commands.
 *  `Ctrl-Alt-[` runs `foldAllTargets`, matching Obsidian's replacement of the
 *  stock `foldAll` command (every document line, nested targets included). */
export const foldKeymap = [
  { key: "Ctrl-Shift-[", mac: "Cmd-Alt-[", run: foldCodeWithAuthority },
  { key: "Ctrl-Shift-]", mac: "Cmd-Alt-]", run: unfoldCodeWithAuthority },
  {
    key: "Ctrl-Alt-[",
    run: (view: EditorView) => {
      const settings = view.state.facet(foldSettingsFacet);
      return settings.foldHeading || settings.foldIndent
        ? foldAllTargets(view)
        : false;
    },
  },
  { key: "Ctrl-Alt-]", run: unfoldAll },
];

/** Fold providers + the composite service. Installed with the indicator so
 *  edit and reading mode share one fold authority. */
export const foldsExtension: Extension = [
  foldProviderFacet.of(headingFold),
  foldProviderFacet.of(indentationFold),
  foldProviderFacet.of(frontmatterFold),
  Prec.high(foldService.of(compositeFoldService)),
];
