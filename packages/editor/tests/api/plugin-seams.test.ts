/**
 * Plugin ecosystem seams (ADR-036 direction) — the runtime registration
 * surface for block widgets, syntax manifests, and fence tags, plus the walk
 * paths that dispatch plugin contributions without a package source edit.
 *
 * Models a hypothetical "kanban plugin":
 *   1. `registerFencedBlockTag("kanban", "KanbanBlock")` — its fence tag
 *      parses into a typed node (no grammar row needed).
 *   2. `registerSyntaxManifest` — declares the node + hidden marks.
 *   3. `registerBlockWidget` / `blockWidgetSpecsFacet` — renders the typed
 *      node via the single live-preview walk.
 *
 * The registries are module-global; every test unregisters what it registers
 * so suites stay isolated.
 */
import { describe, expect, it, afterEach } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import {
  WidgetType,
  type DecorationSet,
} from "@codemirror/view";
import type { SyntaxNodeRef, Tree } from "@lezer/common";
import {
  blockWidgetSpecsFacet,
  type BlockWidgetSpec,
} from "../../src/block-widgets/registry";
import {
  createBasaltGrammar,
  isSyntaxHiddenMark,
  registerSyntaxManifest,
  unregisterSyntaxManifest,
  type SyntaxManifest,
} from "../../src/syntax/registry";
import {
  registerFencedBlockTag,
  unregisterFencedBlockTag,
} from "../../src/syntax/fenced-blocks";
import { buildPreviewState } from "../../src/preview/collector";

/** Minimal renderable widget for a plugin block. */
class KanbanWidget extends WidgetType {
  eq(other: KanbanWidget): boolean {
    return other.constructor === KanbanWidget;
  }
  toDOM() {
    return document.createElement("div");
  }
}

/** The kanban plugin's block-widget spec — renders the typed node. */
const kanbanSpec: BlockWidgetSpec = {
  id: "kanban",
  matches: (node: SyntaxNodeRef) => node.type.name === "KanbanBlock",
  parse: () => ({}),
  render: () => new KanbanWidget(),
};

const KANBAN_MANIFEST: SyntaxManifest = {
  id: "kanban",
  description: "kanban blocks — typed KanbanBlock node via a plugin fence tag.",
  nodeNames: ["KanbanBlock"],
  hiddenMarks: ["KanbanMark"],
  fixtures: ["```kanban\nTODO\n```"],
};

/** State whose grammar folds the CURRENT (base + plugin) registry. */
function stateFor(doc: string, ...extensions: Extension[]): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      markdown({
        base: markdownLanguage,
        extensions: createBasaltGrammar(),
      }),
      ...extensions,
    ],
  });
}

function treeOf(state: EditorState): Tree {
  return (
    ensureSyntaxTree(state, state.doc.length, 10_000) ?? syntaxTree(state)
  );
}

function nodeNames(tree: Tree): Set<string> {
  const found = new Set<string>();
  tree.iterate({
    enter(node) {
      found.add(node.type.name);
    },
  });
  return found;
}

function walkWidgets(decorations: DecorationSet): unknown[] {
  const out: unknown[] = [];
  decorations.between(0, 1e9, (_from, _to, value) => {
    if (value.spec.widget) out.push(value.spec.widget);
  });
  return out;
}

afterEach(() => {
  unregisterFencedBlockTag("kanban");
  unregisterSyntaxManifest("kanban");
});

describe("fence-tag registry — plugin block languages", () => {
  it("parses a registered fence tag into its typed node", () => {
    registerFencedBlockTag("kanban", "KanbanBlock");
    const tree = treeOf(stateFor("```kanban\nTODO\n```"));
    expect(nodeNames(tree).has("KanbanBlock")).toBe(true);
    // The base block languages still parse as before.
    expect(nodeNames(tree).has("FencedCode")).toBe(false);
  });

  it("unregistered tags ride the base FencedCode node", () => {
    const tree = treeOf(stateFor("```kanban\nTODO\n```"));
    const names = nodeNames(tree);
    expect(names.has("KanbanBlock")).toBe(false);
    expect(names.has("FencedCode")).toBe(true);
  });
});

describe("syntax manifest registry", () => {
  it("feeds plugin hidden marks to live mark-hiding", () => {
    registerSyntaxManifest(KANBAN_MANIFEST);
    expect(isSyntaxHiddenMark("KanbanMark")).toBe(true);
    unregisterSyntaxManifest("kanban");
    expect(isSyntaxHiddenMark("KanbanMark")).toBe(false);
  });

  it("folds registered manifests into the grammar", () => {
    registerSyntaxManifest({
      id: "kanban",
      description: "kanban blocks.",
      nodeNames: ["KanbanBlock"],
      fixtures: ["```kanban\nTODO\n```"],
    });
    const grammar = createBasaltGrammar();
    // Tail is the fenced-block parser built from the merged tag map, which
    // must now declare the plugin node name. Add the tag so the parser
    // actually emits it.
    registerFencedBlockTag("kanban", "KanbanBlock");
    const tree = treeOf(stateFor("```kanban\nTODO\n```"));
    expect(nodeNames(tree).has("KanbanBlock")).toBe(true);
    expect(grammar.length).toBeGreaterThan(0);
  });
});

describe("live-preview walk — plugin widget dispatch", () => {
  it("renders a plugin widget for its typed block node", () => {
    registerFencedBlockTag("kanban", "KanbanBlock");
    const state = stateFor(
      "```kanban\nTODO\n```",
      blockWidgetSpecsFacet.of(kanbanSpec),
    );
    const { decorations } = buildPreviewState(state, false);
    expect(
      walkWidgets(decorations).some((w) => w instanceof KanbanWidget),
    ).toBe(true);
  });

  it("lets a FencedCode-tag plugin claim an unregistered fence without touching others", () => {
    const todoistSpec: BlockWidgetSpec = {
      id: "todoist",
      matches: (node: SyntaxNodeRef) => node.type.name === "FencedCode",
      parse: (state, node) => {
        const line = state.doc.lineAt(node.from);
        const tag = line.text.match(/^```([^\s]*)/)?.[1] ?? "";
        return tag === "todoist" ? {} : null;
      },
      render: () => new KanbanWidget(),
    };
    const state = stateFor(
      "```todoist\nbuy milk\n```\n\n```js\nconst x = 1;\n```",
      blockWidgetSpecsFacet.of(todoistSpec),
    );
    const { decorations } = buildPreviewState(state, false);
    const widgets = walkWidgets(decorations);
    expect(widgets.filter((w) => w instanceof KanbanWidget)).toHaveLength(1);
    // The unclaimed ```js fence is untouched by the plugin.
    const names = nodeNames(treeOf(state));
    expect(names.has("FencedCode")).toBe(true);
  });

  it("dispatches plugin specs in the default arm for nodes outside the switch", () => {
    const linkSpec: BlockWidgetSpec = {
      id: "link-decorator",
      matches: (node: SyntaxNodeRef) => node.type.name === "Link",
      parse: () => ({}),
      render: () => new KanbanWidget(),
    };
    const state = stateFor(
      "[text](https://example.com)",
      blockWidgetSpecsFacet.of(linkSpec),
    );
    const { decorations } = buildPreviewState(state, false);
    expect(
      walkWidgets(decorations).some((w) => w instanceof KanbanWidget),
    ).toBe(true);
  });
});