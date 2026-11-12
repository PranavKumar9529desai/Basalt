/**
 * Test helper: create an EditorState configured with Basalt's markdown grammar
 * (wikilinks, embeds, highlights, frontmatter, tables) and optionally extra
 * extensions (e.g. the live-preview plugin), then read a guaranteed-complete
 * Lezer tree.
 *
 * This mirrors the `base` extension group from edit/reading surfaces via the
 * syntax registry (ADR-026) without pulling in the full extension stack
 * (suggestions, WASM block-widget parsers, themes) that isn't needed for
 * grammar/handler unit tests.
 */

import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree, ensureSyntaxTree } from "@codemirror/language";
import {
  EditorState,
  EditorSelection,
  type Extension,
} from "@codemirror/state";
import type { Tree } from "@lezer/common";
import { createBasaltGrammar } from "../../src/syntax/registry";

/** The custom Lezer markdown extensions Basalt adds on top of CommonMark —
 * folded from the syntax registry, the single source of truth. */
export const basaltMarkdownExtensions = createBasaltGrammar();

/**
 * A doc string with `|` markers for one or more cursors, e.g. `"# He|llo"`.
 * The cursor markers are stripped and parsed into a selection. This mirrors
 * the `@codemirror/lang-markdown` test helper convention.
 */
export function stripPipes(input: string): {
  doc: string;
  cursors: number[];
} {
  let doc = "";
  const cursors: number[] = [];
  let pos = 0;
  for (const ch of input) {
    if (ch === "|") {
      cursors.push(pos);
    } else {
      doc += ch;
      pos++;
    }
  }
  return { doc, cursors };
}

export interface ParseMarkdownResult {
  state: EditorState;
  /** A complete Lezer tree covering the whole document. */
  tree: Tree;
  /** The document text (cursor markers stripped). */
  doc: string;
}

export interface CreateEditorStateOptions {
  /** Extra CM6 extensions to layer on top of the Basalt grammar (e.g. `livePreviewPlugin`). */
  extensions?: Extension[];
  /** Cursor to set. Pass `{ anchor, head }` for a range selection. */
  selection?: number | { anchor: number; head: number };
}

/**
 * Create an EditorState configured with Basalt's markdown grammar — the single
 * state constructor for every grammar/handler test. Layers on top of
 * `basaltMarkdownExtensions` (the syntax registry, §ADR-026) and any extra
 * extensions.
 */
export function createEditorState(
  doc: string,
  opts: CreateEditorStateOptions = {},
): EditorState {
  const extensions: Extension[] = [
    markdown({
      base: markdownLanguage,
      extensions: basaltMarkdownExtensions,
    }),
    ...(opts.extensions ?? []),
  ];

  let selection: EditorSelection | undefined;
  if (opts.selection !== undefined) {
    const { anchor, head } =
      typeof opts.selection === "number"
        ? { anchor: opts.selection, head: opts.selection }
        : opts.selection;
    selection = EditorSelection.create([
      anchor === head
        ? EditorSelection.cursor(anchor)
        : EditorSelection.range(anchor, head),
    ]);
  }

  return EditorState.create({ doc, selection, extensions });
}

/**
 * Create an EditorState + guaranteed-complete syntax tree for a markdown doc.
 *
 * @param doc  Raw markdown; may contain `|` cursor markers (unless
 *             `opts.pipes` is false, for docs where `|` is literal — tables,
 *             embed aliases).
 * @param opts.extensions  Extra CM6 extensions to layer on (e.g. `livePreviewPlugin`).
 * @param opts.selection   Cursor to set (overrides any `|` markers in `doc`).
 * @param opts.pipes       Set false to keep `|` as literal text (no cursor markers).
 */
export function parseMarkdown(
  doc: string,
  opts: {
    extensions?: Extension[];
    selection?: number | { anchor: number; head: number };
    pipes?: boolean;
  } = {},
): ParseMarkdownResult {
  const stripped = opts.pipes === false ? null : stripPipes(doc);
  const cleanDoc = stripped?.doc ?? doc;
  const cursors = stripped?.cursors ?? [];

  let selection: number | { anchor: number; head: number } | undefined;
  if (opts.selection !== undefined) {
    selection = opts.selection;
  } else if (cursors.length > 0) {
    selection = cursors[0];
  }

  const state = createEditorState(cleanDoc, {
    extensions: opts.extensions,
    selection,
  });

  // Force a full synchronous parse. Null only if the 10s budget is blown,
  // which is impossible for the small fixture docs used here.
  const tree =
    ensureSyntaxTree(state, state.doc.length, 10_000) ?? syntaxTree(state);

  return { state, tree, doc: cleanDoc };
}

/** Every node name in `tree`, in traversal order (duplicates kept). */
export function collectNodeNames(tree: Tree): string[] {
  const names: string[] = [];
  tree.iterate({
    enter(node) {
      names.push(node.name);
    },
  });
  return names;
}
