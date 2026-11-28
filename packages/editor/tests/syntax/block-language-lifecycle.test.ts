/**
 * Plugin block-language lifecycle (ADR-026 single grammar, ADR-049 arbitration).
 *
 * One registration reserves every alias, makes the single tagged-fence parser
 * emit the typed node, and contributes the widget that claims it. Unregistering
 * removes all three. Built-in aliases are rejected at registration with the
 * owning block language named in the diagnostic.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import {
  isBlockLanguageTag,
  registerBlockLanguage,
  unregisterBlockLanguage,
} from "../../src/index";
import { buildPreviewState } from "../../src/preview/collector";
import { defineBlockWidget } from "../../src/block-widgets/registry";
import { createBasaltGrammar } from "../../src/syntax/registry";
import { blockLanguageFenceMap } from "../../src/syntax/block-languages";
import { collectNodeNames } from "../_helpers/parse-markdown";

function render(
  doc: string,
  ...extensions: Extension[]
): { nodeNames: Set<string>; specIds: string[] } {
  const state = EditorState.create({
    doc,
    extensions: [
      markdown({
        base: markdownLanguage,
        extensions: createBasaltGrammar(),
      }),
      ...extensions,
    ],
  });
  const tree =
    ensureSyntaxTree(state, state.doc.length, 10_000) ?? syntaxTree(state);
  const specIds: string[] = [];
  buildPreviewState(state, false).decorations.between(
    0,
    state.doc.length,
    (_from, _to, value) => {
      const widget = (
        value.spec as { widget?: { descriptor?: { specId?: string } } }
      ).widget;
      if (widget?.descriptor?.specId) specIds.push(widget.descriptor.specId);
    },
  );
  return { nodeNames: new Set(collectNodeNames(tree)), specIds };
}

afterEach(() => {
  for (const id of ["kanban", "kanban-a", "kanban-b", "imposter"]) {
    unregisterBlockLanguage(id);
  }
});

describe("plugin block-language lifecycle", () => {
  it("registers reservation, typed parsing and widget claim in one call, then removes them all", () => {
    const registration = registerBlockLanguage({
      id: "kanban",
      aliases: ["kanban", "board"],
      nodeName: "KanbanBlock",
    });
    expect(registration).not.toBeNull();

    const doc = "```kanban\nTODO\n```";
    const before = render(doc, defineBlockWidget(registration!.spec));
    expect(before.nodeNames.has("KanbanBlock")).toBe(true);
    expect(before.specIds).toContain("plugin-block-kanban");
    expect(isBlockLanguageTag("kanban")).toBe(true);
    expect(blockLanguageFenceMap()["board"]).toBe("KanbanBlock");

    registration!.dispose();
    const after = render(doc, defineBlockWidget(registration!.spec));
    expect(after.nodeNames.has("KanbanBlock")).toBe(false);
    expect(after.nodeNames.has("FencedCode")).toBe(true);
    expect(after.specIds).not.toContain("plugin-block-kanban");
    expect(isBlockLanguageTag("kanban")).toBe(false);
    expect(isBlockLanguageTag("board")).toBe(false);
    expect(blockLanguageFenceMap()["board"]).toBeUndefined();
  });

  it("refcounts a typed node shared by two plugin tags", () => {
    const first = registerBlockLanguage({
      id: "kanban-a",
      aliases: ["kanban"],
      nodeName: "SharedKanbanBlock",
    });
    const second = registerBlockLanguage({
      id: "kanban-b",
      aliases: ["board"],
      nodeName: "SharedKanbanBlock",
    });
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();

    const doc = "```board\nTODO\n```";
    const both = render(doc, defineBlockWidget(first!.spec), defineBlockWidget(second!.spec));
    expect(both.nodeNames.has("SharedKanbanBlock")).toBe(true);
    // Both specs claim the shared typed node; ADR-049 keeps registration order.
    expect(both.specIds).toContain("plugin-block-kanban-a");

    first!.dispose();
    const remaining = render(doc, defineBlockWidget(second!.spec));
    expect(remaining.nodeNames.has("SharedKanbanBlock")).toBe(true);
    expect(remaining.specIds).toContain("plugin-block-kanban-b");
    expect(isBlockLanguageTag("kanban")).toBe(false);
    expect(isBlockLanguageTag("board")).toBe(true);

    second!.dispose();
    const none = render(doc, defineBlockWidget(second!.spec));
    expect(none.nodeNames.has("SharedKanbanBlock")).toBe(false);
    expect(none.nodeNames.has("FencedCode")).toBe(true);
  });

  it("a stale dispose() leaves a newer registration of the same id intact", () => {
    const first = registerBlockLanguage({
      id: "kanban",
      aliases: ["kanban"],
      nodeName: "KanbanBlock",
      className: "first-payload",
    });
    expect(first).not.toBeNull();

    // A plugin rebuild replaces the contribution for the same id, aliases and
    // typed node, but hands back a fresh rendering payload.
    const replacement = registerBlockLanguage({
      id: "kanban",
      aliases: ["kanban"],
      nodeName: "KanbanBlock",
      className: "second-payload",
    });
    expect(replacement).not.toBeNull();
    expect(replacement).not.toBe(first);
    expect(replacement!.config.className).toBe("second-payload");

    const doc = "```kanban\nTODO\n```";

    // Disposing the superseded registration leaves the one that replaced it
    // intact: reservation, typed parsing and widget claim all stay.
    first!.dispose();
    expect(isBlockLanguageTag("kanban")).toBe(true);
    expect(blockLanguageFenceMap()["kanban"]).toBe("KanbanBlock");
    const still = render(doc, defineBlockWidget(replacement!.spec));
    expect(still.nodeNames.has("KanbanBlock")).toBe(true);
    expect(still.specIds).toContain("plugin-block-kanban");

    // Disposing the live registration removes every derived contribution.
    replacement!.dispose();
    expect(isBlockLanguageTag("kanban")).toBe(false);
    expect(blockLanguageFenceMap()["kanban"]).toBeUndefined();
    const gone = render(doc, defineBlockWidget(replacement!.spec));
    expect(gone.nodeNames.has("FencedCode")).toBe(true);
    expect(gone.specIds).not.toContain("plugin-block-kanban");
  });

  it("rejects a built-in alias with a diagnostic naming its owning block language", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const rejected = registerBlockLanguage({
        id: "imposter",
        aliases: ["TASK"],
        nodeName: "FakeTasksBlock",
      });
      expect(rejected).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("tasks block language");

      const doc = "```task\nnot done\n```";
      const tree = render(doc);
      expect(tree.nodeNames.has("TasksQuery")).toBe(true);
      expect(blockLanguageFenceMap()["task"]).toBe("TasksQuery");
    } finally {
      warn.mockRestore();
    }
  });

  it("rejects a plugin alias owned by another plugin, naming its owner", () => {
    const owner = registerBlockLanguage({
      id: "kanban-a",
      aliases: ["kanban"],
      nodeName: "KanbanBlock",
    });
    expect(owner).not.toBeNull();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(
        registerBlockLanguage({
          id: "kanban-b",
          aliases: [" KANBAN "],
          nodeName: "OtherBlock",
        }),
      ).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("kanban-a block language");
    } finally {
      warn.mockRestore();
    }
  });
});
