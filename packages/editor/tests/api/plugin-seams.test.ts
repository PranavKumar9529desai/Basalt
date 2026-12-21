/**
 * Plugin ecosystem seams (ADR-046 direction) — the runtime registration
 * surface for block widgets, syntax manifests, and fence tags, plus the walk
 * paths that dispatch plugin contributions without a package source edit.
 *
 * Models a hypothetical "kanban plugin":
 *   1. `registerBlockLanguage({ aliases: ["kanban"], nodeName: "KanbanBlock" })`
 *      — reserves the tag, claims the typed node and contributes its widget.
 *   2. `registerSyntaxManifest` — declares the hidden marks.
 *   3. `defineBlockWidget` / `blockWidgetSpecsFacet` — custom specs can still
 *      claim nodes via the single live-preview walk.
 *
 * The registries are module-global; every test unregisters what it registers
 * so suites stay isolated.
 */
import { describe, expect, it, afterEach } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import type { DecorationSet } from "@codemirror/view";
import type { Tree } from "@lezer/common";
import { collectNodeNames } from "../_helpers/parse-markdown";
import {
  blockWidgetSpecsFacet,
  defineBlockWidget,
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
  registerBlockLanguage,
  unregisterBlockLanguage,
} from "../../src/syntax/block-languages";
import { buildPreviewState } from "../../src/preview/collector";

/** The kanban plugin registers one block language at boot. */
function registerKanban() {
  const registration = registerBlockLanguage({
    id: "kanban",
    aliases: ["kanban"],
    nodeName: "KanbanBlock",
  });
  if (registration === null) throw new Error("expected a kanban registration");
  return registration;
}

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
    selection: { anchor: doc.length },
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
  return ensureSyntaxTree(state, state.doc.length, 10_000) ?? syntaxTree(state);
}

function nodeNames(tree: Tree): Set<string> {
  return new Set(collectNodeNames(tree));
}

/** Spec ids of the block widgets a build emitted, in document order. */
function widgetSpecIds(decorations: DecorationSet): string[] {
  const out: string[] = [];
  decorations.between(0, 1e9, (_from, _to, value) => {
    const widget = (
      value.spec as { widget?: { descriptor?: { specId?: string } } }
    ).widget;
    if (widget?.descriptor?.specId) out.push(widget.descriptor.specId);
  });
  return out;
}

afterEach(() => {
  unregisterBlockLanguage("kanban");
  unregisterSyntaxManifest("kanban");
});

describe("fence-tag registry — plugin block languages", () => {
  it("parses a registered fence tag into its typed node", () => {
    registerKanban();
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
    registerKanban();
    registerSyntaxManifest({
      id: "kanban",
      description: "kanban blocks.",
      nodeNames: ["KanbanBlock"],
      fixtures: ["```kanban\nTODO\n```"],
    });
    const grammar = createBasaltGrammar();
    const tree = treeOf(stateFor("```kanban\nTODO\n```"));
    expect(nodeNames(tree).has("KanbanBlock")).toBe(true);
    expect(grammar.length).toBeGreaterThan(0);
  });
});

describe("live-preview walk — plugin widget dispatch", () => {
  it("renders a plugin widget for its typed block node", () => {
    const registration = registerKanban();
    const state = stateFor(
      "```kanban\nTODO\n```",
      defineBlockWidget(registration.spec),
    );
    const { decorations } = buildPreviewState(state, false);
    expect(widgetSpecIds(decorations)).toContain("plugin-block-kanban");
  });

  it("lets a FencedCode-tag plugin claim an unregistered fence without touching others", () => {
    const todoistSpec: BlockWidgetSpec = {
      id: "todoist",
      claim: (probe) =>
        probe.node === "FencedCode" && probe.info === "todoist",
      mount: () => ({ el: document.createElement("div") }),
      height: () => -1,
      events: "own",
      editTrigger: "explicit",
    };
    const state = stateFor(
      "```todoist\nbuy milk\n```\n\n```js\nconst x = 1;\n```",
      blockWidgetSpecsFacet.of(todoistSpec),
    );
    const { decorations } = buildPreviewState(state, false);
    expect(widgetSpecIds(decorations)).toEqual(["todoist"]);
    // The unclaimed ```js fence is untouched by the plugin.
    expect(nodeNames(treeOf(state)).has("FencedCode")).toBe(true);
  });

  it("dispatches plugin specs in the default arm for nodes outside the switch", () => {
    const linkSpec: BlockWidgetSpec = {
      id: "link-decorator",
      claim: (probe) => probe.node === "Link",
      mount: () => ({ el: document.createElement("div") }),
      height: () => -1,
      events: "own",
      editTrigger: "explicit",
    };
    const state = stateFor(
      "[text](https://example.com)",
      blockWidgetSpecsFacet.of(linkSpec),
    );
    const { decorations } = buildPreviewState(state, false);
    expect(widgetSpecIds(decorations)).toContain("link-decorator");
  });
});

describe("arbitration", () => {
  const claimFence = (probe: { node: string; info: string }) =>
    probe.node === "FencedCode" && probe.info === "shared";

  const firstParty: BlockWidgetSpec = {
    id: "first-party",
    precedence: 10,
    claim: claimFence,
    mount: () => ({ el: document.createElement("div") }),
    height: () => -1,
    events: "own",
    editTrigger: "explicit",
  };

  const pluginTier: BlockWidgetSpec = {
    id: "plugin-tier",
    claim: claimFence,
    mount: () => ({ el: document.createElement("div") }),
    height: () => -1,
    events: "own",
    editTrigger: "explicit",
  };

  it("a first-party spec beats a plugin-tier spec on the same node", () => {
    // Registration order is deliberately hostile: plugin first.
    const state = stateFor(
      "```shared\nbody\n```",
      blockWidgetSpecsFacet.of(pluginTier),
      blockWidgetSpecsFacet.of(firstParty),
    );
    expect(widgetSpecIds(buildPreviewState(state, false).decorations)).toEqual([
      "first-party",
    ]);
  });

  it("ties keep registration order, and only one widget renders", () => {
    const older: BlockWidgetSpec = { ...pluginTier, id: "older" };
    const younger: BlockWidgetSpec = { ...pluginTier, id: "younger" };
    const state = stateFor(
      "```shared\nbody\n```",
      blockWidgetSpecsFacet.of(older),
      blockWidgetSpecsFacet.of(younger),
    );
    expect(widgetSpecIds(buildPreviewState(state, false).decorations)).toEqual([
      "older",
    ]);
  });

  it("defineBlockWidget registers a claimable spec", () => {
    const state = stateFor(
      "```shared\nbody\n```",
      defineBlockWidget({ ...pluginTier, id: "defined", precedence: 1 }),
    );
    expect(widgetSpecIds(buildPreviewState(state, false).decorations)).toEqual([
      "defined",
    ]);
  });
});
