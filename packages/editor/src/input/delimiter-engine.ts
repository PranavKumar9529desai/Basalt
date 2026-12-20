import { EditorSelection, Prec, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  acceptCompletion,
  selectedCompletion,
  startCompletion,
} from "@codemirror/autocomplete";
import type { LinkCompletion } from "../suggestions/link-rows";
import { setAcceptTrigger } from "../suggestions/state";
import {
  isHighlightBlockedAt,
  isOpeningHighlightDelimiter,
  trimSelectionBounds,
} from "./formatting";

interface DelimiterPair {
  open: string;
  close: string;
}

const SELECTION_WRAP_PAIRS: Record<string, DelimiterPair> = {
  "(": { open: "(", close: ")" },
  ")": { open: "(", close: ")" },
  "[": { open: "[", close: "]" },
  "]": { open: "[", close: "]" },
  "{": { open: "{", close: "}" },
  "}": { open: "{", close: "}" },
  "<": { open: "<", close: ">" },
  ">": { open: "<", close: ">" },
  '"': { open: '"', close: '"' },
  "'": { open: "'", close: "'" },
  "`": { open: "`", close: "`" },
  "*": { open: "*", close: "*" },
  _: { open: "_", close: "_" },
  "~": { open: "~~", close: "~~" },
  "=": { open: "==", close: "==" },
  $: { open: "$", close: "$" },
  "%": { open: "%%", close: "%%" },
};

/** Delimiters that have a symmetric markdown pair, and what one stroke inserts. */
const EMPTY_PAIR_INSERTS: Record<
  string,
  { insert: string; cursorOffset: number }
> = {
  "`": { insert: "``", cursorOffset: 1 },
  "*": { insert: "**", cursorOffset: 1 },
  _: { insert: "__", cursorOffset: 1 },
};

/** Fullwidth bracket sequences a CJK layout produces, longest first so
 *  `！【【` wins over `【【`. */
const FULLWIDTH_BRACKETS: readonly (readonly [RegExp, string])[] = [
  [/！【【/g, "![["],
  [/【【/g, "[["],
  [/】】/g, "]]"],
];

function normalizeFullwidthBrackets(text: string): string {
  let next = text;
  for (const [pattern, replacement] of FULLWIDTH_BRACKETS)
    next = next.replace(pattern, replacement);
  return next;
}

/**
 * Delimiter Engine (ADR-Obsidian Parity):
 * Intercepts text insertion via EditorView.inputHandler to provide:
 * 1. Safe delimiter selection wrapping across multi-cursor ranges (trims whitespace for CommonMark flanking).
 * 2. Compounding wikilink wrapping: typing `[` on `[selection]` upgrades to `[[selection]]`.
 * 3. Multi-line code fence wrapping: typing ` ` ` on multi-line selection wraps in triple backticks.
 * 4. Markdown auto-pairing for the delimiters that have a symmetric pair
 *    (`*`, `_`, `` ` ``) without the CodeMirror 6 "bold lockout" skip-over bug.
 * 5. Fence completion: the backtick pair plus one more stroke on a line of its
 *    own becomes a fenced code block.
 * 6. Type-through skip-over when typing closing delimiters.
 * 7. `==` pairing on the second stroke (a two-character delimiter cannot pair
 *    on the first without producing `====`), never when it closes a highlight.
 */
export const delimiterEngineExtension: Extension = Prec.high(
  EditorView.inputHandler.of((view, from, to, text) => {
    // 1. Guard against active IME / CJK / dead-key composition sessions. The
    //    final composed text is flushed after compositionend (compositionStarted
    //    is false again), so post-composition normalization still sees it.
    if (view.composing || view.compositionStarted) return false;

    const { state } = view;

    // 2. Fullwidth bracket sequences from a CJK layout become wikilink
    //    delimiters as one edit. A sequence completed by the current stroke
    //    rewrites the preceding characters too, so `！【【` still lands as
    //    `![[` in a single undoable transaction.
    if (from === to && /^[【】！]+$/.test(text)) {
      const prefixLen = Math.min(2, from);
      const prefix = state.doc.sliceString(from - prefixLen, from);
      const combined = prefix + text;
      const normalized = normalizeFullwidthBrackets(combined);
      if (normalized !== combined) {
        view.dispatch({
          changes: { from: from - prefixLen, to, insert: normalized },
          selection: EditorSelection.cursor(
            from - prefixLen + normalized.length,
          ),
          userEvent: "input.type",
        });
        return true;
      }
    }
    const normalizedText = normalizeFullwidthBrackets(text);
    if (normalizedText !== text) {
      view.dispatch({
        changes: { from, to, insert: normalizedText },
        selection: EditorSelection.cursor(from + normalizedText.length),
        userEvent: "input.type",
      });
      return true;
    }

    // 3. `|` accepts a highlighted resolved target/subpath and opens the alias.
    //    With no resolved row it falls through as a literal pipe.
    if (text === "|" && from === to) {
      const selected = selectedCompletion(state) as LinkCompletion | null;
      if (selected?.stage && !selected.unresolved) {
        view.dispatch({ effects: setAcceptTrigger.of("pipe") });
        if (acceptCompletion(view)) return true;
        view.dispatch({ effects: setAcceptTrigger.of(null) });
      }
      return false;
    }

    const hasSelection = state.selection.ranges.some((r) => !r.empty);

    // Case A: Selection wrapping
    if (hasSelection) {
      const pair = SELECTION_WRAP_PAIRS[text];
      if (!pair) return false;

      const doc = state.doc;
      let handledAny = false;

      const tr = state.changeByRange((range) => {
        if (range.empty) {
          // In mixed multi-cursor selections, collapsed cursors pair or skip
          return { range };
        }

        // --- Specialized Wrap 1: Wikilink compounding ---
        // Typing `[` over `[selection]` or when inner text is selected inside `[...]`
        if (text === "[") {
          const isSingleLine =
            doc.lineAt(range.from).number === doc.lineAt(range.to).number;
          if (isSingleLine) {
            // Check if selection itself includes brackets: e.g. `[My Note]`
            const selText = doc.sliceString(range.from, range.to);
            if (
              selText.startsWith("[") &&
              selText.endsWith("]") &&
              selText.length >= 2
            ) {
              handledAny = true;
              return {
                changes: [
                  { from: range.from, insert: "[" },
                  { from: range.to, insert: "]" },
                ],
                range: EditorSelection.range(range.from + 1, range.to + 1),
              };
            }

            // Check if selection is inside brackets: e.g. `[` + `My Note` + `]`
            const charBefore =
              range.from > 0 ? doc.sliceString(range.from - 1, range.from) : "";
            const charAfter =
              range.to < doc.length
                ? doc.sliceString(range.to, range.to + 1)
                : "";
            if (charBefore === "[" && charAfter === "]") {
              handledAny = true;
              return {
                changes: [
                  { from: range.from - 1, insert: "[" },
                  { from: range.to + 1, insert: "]" },
                ],
                range: EditorSelection.range(range.from + 1, range.to + 1),
              };
            }
          }
        }

        // Specialized Wrap 2: Multi-line code fence wrap
        if (
          text === "`" &&
          doc.lineAt(range.from).number !== doc.lineAt(range.to).number
        ) {
          const startLine = doc.lineAt(range.from);
          const endLine = doc.lineAt(range.to);
          const effectiveEndLine =
            endLine.from === range.to && range.to > range.from
              ? doc.lineAt(range.to - 1)
              : endLine;
          handledAny = true;
          return {
            changes: [
              { from: startLine.from, insert: "```\n" },
              { from: effectiveEndLine.to, insert: "\n```" },
            ],
            range: EditorSelection.range(
              startLine.from + 4,
              effectiveEndLine.to + 4,
            ),
          };
        }

        // --- Standard Wrap: CommonMark whitespace-trimmed inline wrap ---
        const trimmed = trimSelectionBounds(doc, range.from, range.to);
        if (trimmed.from >= trimmed.to) {
          // Entire selection is whitespace — do not format empty space
          return { range };
        }

        handledAny = true;
        return {
          changes: [
            { from: trimmed.from, insert: pair.open },
            { from: trimmed.to, insert: pair.close },
          ],
          range: EditorSelection.range(
            trimmed.from + pair.open.length,
            trimmed.to + pair.open.length,
          ),
        };
      });

      if (handledAny) {
        view.dispatch(tr, {
          userEvent: "input.wrap",
          scrollIntoView: true,
        });
        return true;
      }
      return false;
    }

    // Case B: Collapsed cursor auto-pairing & skip-over
    // Let native closeBrackets() handle plain parens, braces, and quotes
    if (text === "(" || text === "{" || text === '"' || text === "'") {
      return false;
    }

    // Guard: ignore multi-char insertions like paste or snippets
    if (text.length !== 1) return false;

    const doc = state.doc;
    const charBefore = from > 0 ? doc.sliceString(from - 1, from) : "";
    const charAfter = from < doc.length ? doc.sliceString(from, from + 1) : "";

    // 1. Fence completion: the backtick pair plus a third stroke on a line of
    //    its own opens a fenced block with the cursor on the empty body line.
    if (text === "`") {
      const line = doc.lineAt(from);
      const before = doc.sliceString(line.from, from);
      const after = doc.sliceString(from, line.to);
      const leading = /^( {0,3})(``)$/.exec(before);
      if (leading && /^[ \t]*$/.test(after)) {
        const indent = leading[1];
        view.dispatch({
          changes: {
            from: line.from,
            to: line.to,
            insert: `${indent}\`\`\`\n\n${indent}\`\`\``,
          },
          selection: EditorSelection.cursor(line.from + indent.length + 4),
          userEvent: "input.type",
        });
        return true;
      }
    }

    // 2. Skip-Over (Type-Through)
    // If typing closing character directly before it, advance cursor past it
    if (
      (text === ")" && charAfter === ")") ||
      (text === "]" && charAfter === "]") ||
      (text === "}" && charAfter === "}") ||
      (text === "`" && charAfter === "`") ||
      (text === '"' && charAfter === '"') ||
      (text === "'" && charAfter === "'")
    ) {
      view.dispatch({
        selection: EditorSelection.cursor(from + 1),
        userEvent: "input.type",
      });
      return true;
    }

    // Skip-over for the double-delimiter markdown pairs we create (** and __)
    // and for `==` (a highlight pair is created on the second stroke).
    if (
      (text === "*" && doc.sliceString(from, from + 2) === "**") ||
      (text === "_" && doc.sliceString(from, from + 2) === "__") ||
      (text === "=" &&
        doc.sliceString(from, from + 2) === "==" &&
        !isHighlightBlockedAt(state, from))
    ) {
      view.dispatch({
        selection: EditorSelection.cursor(from + 2),
        userEvent: "input.type",
      });
      return true;
    }

    // 3. Wikilink auto-pair: cursor is inside `[|]`, typing `[` upgrades to `[[|]]`
    if (text === "[" && charBefore === "[" && charAfter === "]") {
      view.dispatch({
        changes: [
          { from, insert: "[" },
          { from: from + 1, insert: "]" },
        ],
        selection: EditorSelection.cursor(from + 1),
        userEvent: "input.type",
      });
      startCompletion(view);
      return true;
    }

    // 4. Bold upgrade: cursor is inside `*|*`, typing `*` upgrades to `**|**`
    if (text === "*" && charBefore === "*" && charAfter === "*") {
      view.dispatch({
        changes: [
          { from, insert: "*" },
          { from: from + 1, insert: "*" },
        ],
        selection: EditorSelection.cursor(from + 1),
        userEvent: "input.type",
      });
      return true;
    }

    // 5. Underscore upgrade: cursor is inside `_|_`, typing `_` upgrades to `__|__`
    if (text === "_" && charBefore === "_" && charAfter === "_") {
      view.dispatch({
        changes: [
          { from, insert: "_" },
          { from: from + 1, insert: "_" },
        ],
        selection: EditorSelection.cursor(from + 1),
        userEvent: "input.type",
      });
      return true;
    }

    // 6. Highlight pair: `==` is two characters, so the pair is created by the
    //    second stroke. Pairing the first produced `====`; pairing a closing
    //    pair would turn `==text` + `==` into a stray empty highlight.
    if (
      text === "=" &&
      charBefore === "=" &&
      doc.sliceString(from - 2, from) !== "==" &&
      !isHighlightBlockedAt(state, from) &&
      isOpeningHighlightDelimiter(state, from - 1)
    ) {
      view.dispatch({
        changes: { from, to, insert: "===" },
        selection: EditorSelection.cursor(from + 1),
        userEvent: "input.type",
      });
      return true;
    }

    // 7. Delimiter auto-pairing at empty cursor
    const pairConfig = EMPTY_PAIR_INSERTS[text];
    if (pairConfig) {
      view.dispatch({
        changes: { from, to, insert: pairConfig.insert },
        selection: EditorSelection.cursor(from + pairConfig.cursorOffset),
        userEvent: "input.type",
      });
      return true;
    }
    return false;
  }),
);
