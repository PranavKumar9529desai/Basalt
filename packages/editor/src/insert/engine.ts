import { startCompletion } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import { ViewPlugin, type EditorView } from "@codemirror/view";
import {
  blockMarkerLength,
  bodyWithoutMarkers,
  splitQuotePrefix,
} from "../input/block-markers";
import { renderModeFacet } from "../preview/render-mode";
import { tableNodeAt } from "../tables/navigation";
import {
  closeComposerSessionEffect,
  composerSessionField,
  openPromptSession,
} from "../composer/session";
import { applyWrite, type WriteChange, type WriteSpec } from "../write";
import { bodyStart } from "../frontmatter/body-start";
import { insertEntry } from "./catalogue";
import { insertHostFacet } from "./host";
import type {
  InsertEntry,
  InsertInvocation,
  InsertRecipe,
  InsertRecipeContext,
} from "./types";

/**
 * The one invocation seam every insert trigger calls (ADR-0141). The engine
 * owns gating, placement and the single verified write; entries are pure
 * recipes and presenters are thin.
 */

const BLOCKED_NODES = new Set([
  "FencedCode",
  "CodeBlock",
  "InlineCode",
  "HTMLBlock",
  "InlineMath",
  "BlockMath",
  "YAMLFrontMatter",
]);

/** True when `pos` sits in a region slash inserts must never hijack:
 *  frontmatter, fences, math, inline code, HTML blocks and table cells. */
export function insertRegionBlocked(state: EditorState, pos: number): boolean {
  if (pos < bodyStart(state.doc)) return true;
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1);
  while (node) {
    if (BLOCKED_NODES.has(node.name)) return true;
    node = node.parent;
  }
  return tableNodeAt(state, pos) !== null;
}

export interface SlashToken {
  readonly from: number;
  readonly to: number;
  readonly query: string;
}

/** The rightmost `/` at line start or after whitespace, to the caret. A `/`
 *  mid-word (URL, path, fraction) is never a trigger. */
export function slashTokenAt(state: EditorState, pos: number): SlashToken | null {
  const line = state.doc.lineAt(pos);
  const before = line.text.slice(0, pos - line.from);
  // eslint-disable-next-line basalt/no-adhoc-path-parsing -- this is a slash-command token search, not path parsing
  const index = before.lastIndexOf("/");
  if (index < 0) return null;
  if (index > 0 && !/\s/.test(before[index - 1]!)) return null;
  return { from: line.from + index, to: pos, query: before.slice(index + 1) };
}

/** IME composition flag, mirrored from the DOM by `insertComposingPlugin`
 *  because `CompletionContext` has no view to ask. */
export const insertComposingField = StateField.define<boolean>({
  create: () => false,
  update: (value, tr) => {
    for (const effect of tr.effects) {
      if (effect.is(setInsertComposingEffect)) return effect.value;
    }
    return value;
  },
});
export const setInsertComposingEffect = StateEffect.define<boolean>();

class ComposingPlugin {
  private readonly teardown: () => void;
  constructor(private readonly view: EditorView) {
    const sync = () => {
      const composing = view.composing;
      if (view.state.field(insertComposingField, false) !== composing) {
        view.dispatch({ effects: setInsertComposingEffect.of(composing) });
      }
    };
    view.dom.addEventListener("compositionstart", sync);
    view.dom.addEventListener("compositionupdate", sync);
    view.dom.addEventListener("compositionend", sync);
    this.teardown = () => {
      view.dom.removeEventListener("compositionstart", sync);
      view.dom.removeEventListener("compositionupdate", sync);
      view.dom.removeEventListener("compositionend", sync);
    };
    sync();
  }
  destroy(): void {
    this.teardown();
  }
  update(): void {
    const composing = this.view.composing;
    if (this.view.state.field(insertComposingField, false) !== composing) {
      this.view.dispatch({ effects: setInsertComposingEffect.of(composing) });
    }
  }
}

/** Esc latch for the slash menu: the token position whose menu was dismissed.
 *  Held in state so the provider and the table prompt's Esc-return share it.
 *  It ends with the token: deleting the `/` or moving the caret off that token
 *  clears it, so a new trigger starts fresh. */
export const slashLatchField = StateField.define<number | null>({
  create: () => null,
  update: (value, tr) => {
    for (const effect of tr.effects) {
      if (effect.is(setSlashLatchEffect)) return effect.value;
    }
    if (value === null) return null;
    let pos = value;
    if (tr.docChanged) {
      pos = tr.changes.mapPos(pos, 1);
      if (tr.state.doc.sliceString(pos, pos + 1) !== "/") return null;
    }
    if (tr.selection) {
      const head = tr.state.selection.main.head;
      if (head < pos || head > tr.state.doc.lineAt(pos).to) return null;
    }
    return pos;
  },
});
export const setSlashLatchEffect = StateEffect.define<number | null>();

/** Extensions the suggestions plugin installs so gating can read IME state. */
export const insertGateExtensions: readonly Extension[] = [
  insertComposingField,
  slashLatchField,
  ViewPlugin.fromClass(ComposingPlugin),
];

function selectionGateOpen(state: EditorState): boolean {
  return (
    state.selection.ranges.length === 1 && state.selection.main.empty
  );
}

/** Shared gating for slash triggering/filtering (menu) — placeholder adds
 *  its own live-mode and emptiness checks on top. */
export function slashGateOpen(state: EditorState, pos: number): boolean {
  if (state.field(insertComposingField, false)) return false;
  if (!selectionGateOpen(state)) return false;
  if (state.facet(renderModeFacet) === "reading") return false;
  if (state.field(composerSessionField, false)?.session) return false;
  return !insertRegionBlocked(state, pos);
}

function computeContext(
  state: EditorState,
  invocation: InsertInvocation,
): InsertRecipeContext {
  const docText = state.doc.toString();
  if (invocation.kind === "slash") {
    const { from, to } = invocation.token;
    const line = state.doc.lineAt(from);
    const { prefix, body } = splitQuotePrefix(line.text);
    const markerLength = blockMarkerLength(body);
    const tokenRel = from - line.from - prefix.length;
    const bodyBefore = body.slice(markerLength, tokenRel);
    return {
      invocation,
      docText,
      insertFrom: from,
      insertTo: to,
      insertExpect: docText.slice(from, to),
      lineFrom: line.from,
      lineTo: line.to,
      lineText: line.text,
      prefix,
      bodyBefore,
      isBare: bodyBefore.trim() === "",
    };
  }
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const { prefix, body } = splitQuotePrefix(line.text);
  const markerLength = blockMarkerLength(body);
  return {
    invocation,
    docText,
    insertFrom: head,
    insertTo: head,
    lineFrom: line.from,
    lineTo: line.to,
    lineText: line.text,
    prefix,
    bodyBefore: body.slice(markerLength, head - line.from - prefix.length),
    isBare: body.slice(markerLength, head - line.from - prefix.length).trim() === "",
  };
}

function withPrefix(text: string, prefix: string): string {
  if (!prefix) return text;
  return text.split("\n").join(`\n${prefix}`);
}

/** Caret offset inside `text`, adjusted for prefixes added to later lines. */
function adjustCaret(text: string, offset: number, prefix: string): number {
  if (!prefix) return offset;
  const linesBefore = text.slice(0, offset).split("\n").length - 1;
  return offset + linesBefore * prefix.length;
}

function compile(
  view: EditorView,
  ctx: InsertRecipeContext,
  recipe: InsertRecipe,
  effects: readonly StateEffect<unknown>[] = [],
): boolean {
  const state = view.state;
  const slash = ctx.invocation.kind === "slash";
  const specBase = {
    userEvent: "input.complete",
    ...(effects.length ? { effects } : {}),
  };
  let spec: WriteSpec | null = null;

  switch (recipe.kind) {
    case "block": {
      if (!recipe.text) return false;
      const body = withPrefix(recipe.text, ctx.prefix);
      const caretInBody = adjustCaret(recipe.text, recipe.caretOffset, ctx.prefix);
      if (slash) {
        if (ctx.isBare) {
          const from = ctx.lineFrom + ctx.prefix.length;
          spec = {
            ...specBase,
            changes: [
              { from, to: ctx.insertTo, insert: body, expect: state.doc.sliceString(from, ctx.insertTo) },
            ],
            selection: { anchor: from + caretInBody },
          };
        } else {
          const removed = ctx.insertTo - ctx.insertFrom;
          spec = {
            ...specBase,
            changes: [
              { from: ctx.insertFrom, to: ctx.insertTo, insert: "", expect: ctx.insertExpect },
              { from: ctx.lineTo, to: ctx.lineTo, insert: `\n${ctx.prefix}${body}` },
            ],
            selection: {
              anchor: ctx.lineTo - removed + 1 + ctx.prefix.length + caretInBody,
            },
          };
        }
      } else {
        const gap = ctx.lineText.trim() ? `\n\n${ctx.prefix}` : "";
        spec = {
          ...specBase,
          changes: [{ from: ctx.lineTo, to: ctx.lineTo, insert: gap + body }],
          selection: { anchor: ctx.lineTo + gap.length + caretInBody },
        };
      }
      break;
    }
    case "inline": {
      if (slash) {
        spec = {
          ...specBase,
          changes: [
            { from: ctx.insertFrom, to: ctx.insertTo, insert: recipe.text, expect: ctx.insertExpect },
          ],
          selection: { anchor: ctx.insertFrom + recipe.caretOffset },
        };
      } else {
        spec = {
          ...specBase,
          changes: [{ from: ctx.insertFrom, to: ctx.insertFrom, insert: recipe.text }],
          selection: { anchor: ctx.insertFrom + recipe.caretOffset },
        };
      }
      break;
    }
    case "paragraph": {
      const from = ctx.lineFrom + ctx.prefix.length;
      if (slash) {
        spec = {
          ...specBase,
          changes: [
            { from, to: ctx.insertTo, insert: ctx.bodyBefore, expect: state.doc.sliceString(from, ctx.insertTo) },
          ],
          selection: { anchor: from + ctx.bodyBefore.length },
        };
      } else {
        const { body } = splitQuotePrefix(ctx.lineText);
        spec = {
          ...specBase,
          changes: [{ from, to: ctx.lineTo, insert: bodyWithoutMarkers(body) }],
          selection: "keep-caret" as const,
        };
      }
      break;
    }
    case "changes": {
      spec = {
        ...specBase,
        changes: recipe.changes,
        selection: { anchor: recipe.selectionAnchor },
      };
      break;
    }
  }
  if (!spec) return false;
  const applied = applyWrite(view, spec);
  if (applied && recipe.kind === "inline" && recipe.startCompletion) {
    // After CM's accept cycle finishes closing this completion.
    queueMicrotask(() => startCompletion(view));
  }
  return applied;
}

function finish(
  view: EditorView,
  entry: InsertEntry,
  invocation: InsertInvocation,
  answer?: string,
  effects: readonly StateEffect<unknown>[] = [],
): boolean {
  const ctx = computeContext(view.state, invocation);
  const recipe = entry.recipe(answer === undefined ? ctx : { ...ctx, answer });
  return compile(view, ctx, recipe, effects);
}

function reopenSlashMenu(view: EditorView): void {
  // Clearing the latch is enough: the menu plugin re-evaluates on this
  // transaction and reopens at the still-present token.
  view.dispatch({ effects: setSlashLatchEffect.of(null) });
}

/** Invoke one catalogue entry. Returns true when the insert (or its async
 *  prompt/picker) was started. A caller that already holds the prompt answer
 *  (the Insert menu's picker flyout) passes it and skips the overlay. */
export function invokeInsert(
  view: EditorView,
  entryId: string,
  invocation: InsertInvocation,
  answer?: string,
): boolean {
  const entry = insertEntry(entryId);
  if (!entry) return false;
  const state = view.state;
  if (state.facet(renderModeFacet) === "reading") return false;

  if (invocation.kind === "slash") {
    const { from, to } = invocation.token;
    const token = slashTokenAt(state, to);
    if (!token || token.from !== from) return false;
    if (!slashGateOpen(state, to)) return false;
  }

  // Parameterized entries open the generic prompt host (ADR-0141), unless the
  // caller already picked a value.
  if (entry.prompt) {
    if (answer !== undefined) {
      const applied = finish(view, entry, invocation, answer);
      if (applied) view.focus();
      return applied;
    }
    const prompt = entry.prompt;
    const step = {
      id: "insert-prompt",
      title: prompt.title,
      surface: prompt.surface,
      options: prompt.options.map((option) => ({
        id: option.id,
        label: option.label,
        insert: option.id,
      })),
      ...(prompt.defaultValue ? { value: prompt.defaultValue } : {}),
      ...(prompt.gridColumns ? { gridColumns: prompt.gridColumns } : {}),
    };
    const from = invocation.kind === "slash" ? invocation.token.from : state.selection.main.head;
    const to = invocation.kind === "slash" ? invocation.token.to : state.selection.main.head;
    // The token text as it was when the picker opened: if the user rewrites it
    // while the picker is open, the mapped positions no longer describe the
    // same insert, so the commit is rejected instead of landing on new text.
    const expectedToken = state.doc.sliceString(from, to);
    return openPromptSession(
      view,
      { step, from, to, assoc: -1 },
      (answer) => {
        if (answer === null) {
          if (invocation.kind === "slash") reopenSlashMenu(view);
          return;
        }
        const live = view.state.field(composerSessionField, false)?.session;
        const mapped: InsertInvocation =
          invocation.kind === "slash" && live
            ? { kind: "slash", token: { from: live.anchor.from, to: live.anchor.to } }
            : invocation;
        if (
          mapped.kind === "slash" &&
          view.state.doc.sliceString(mapped.token.from, mapped.token.to) !==
            expectedToken
        ) {
          view.dispatch({ effects: closeComposerSessionEffect.of("resolved") });
          return;
        }
        const applied = finish(view, entry, mapped, answer, [
          closeComposerSessionEffect.of("resolved"),
        ]);
        if (!applied) {
          view.dispatch({ effects: closeComposerSessionEffect.of("resolved") });
        }
      },
    );
  }

  // Host-capability entries (Image): pick → save → inline recipe.
  if (entry.requires?.includes("pickImage")) {
    const caps = state.facet(insertHostFacet);
    if (!caps?.pickImage || !caps.saveImage) return false;
    const pickImage = caps.pickImage;
    const saveImage = caps.saveImage;
    void pickImage().then(async (picked) => {
      if (!picked) return;
      const path = await saveImage(picked.data, picked.filename);
      if (!path) return;
      finish(view, entry, invocation, path);
      view.focus();
    });
    return true;
  }

  const applied = finish(view, entry, invocation);
  if (applied) view.focus();
  return applied;
}

export type { WriteChange };
