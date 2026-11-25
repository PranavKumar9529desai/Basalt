import { describe, expect, it } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { Table } from "@lezer/markdown";
import {
  extractContextMenuState,
  isPointInsideSelection,
  reconcileSelection,
  contextMenuExtension,
} from "../../src/input/context-menu";
import { basaltMarkdownExtensions } from "../_helpers/parse-markdown";
import { renderModeReading } from "../../src/preview/render-mode";
import {
  spellcheckEnabledFacet,
  spellcheckLookupFacet,
} from "../../src/facets";

function createTestView(
  doc: string,
  selection: { anchor: number; head?: number },
  extraExtensions: any[] = [],
) {
  const container = document.createElement("div");
  document.body.appendChild(container);

  const state = EditorState.create({
    doc,
    selection,
    extensions: [
      markdown({
        base: markdownLanguage,
        extensions: [Table, ...basaltMarkdownExtensions],
      }),
      ...extraExtensions,
    ],
  });

  const view = new EditorView({
    state,
    parent: container,
  });

  return {
    view,
    destroy: () => {
      view.destroy();
      container.remove();
    },
  };
}

describe("context-menu state extraction", () => {
  it("captures selection and detects hasSelection: true", () => {
    const doc = "Hello world from Basalt";
    const from = 6;
    const to = 11; // "world"
    const { view, destroy } = createTestView(doc, { anchor: from, head: to });

    try {
      view.posAtCoords = () => 8;
      const state = extractContextMenuState(view, 8, 8);
      expect(state.selection.hasSelection).toBe(true);
      expect(state.selection.from).toBe(from);
      expect(state.selection.to).toBe(to);
      expect(state.selection.text).toBe("world");
      expect(state.searchQuery).toBe("world");
      expect(state.inCodeBlock).toBe(false);
      expect(state.inTable).toBe(false);
    } finally {
      destroy();
    }
  });

  it("differentiates unselected cursor from selection (hasSelection: false)", () => {
    const doc = "Hello world from Basalt";
    const pos = 8; // cursor inside "world"
    const { view, destroy } = createTestView(doc, { anchor: pos });

    try {
      view.posAtCoords = () => pos;
      const state = extractContextMenuState(view, 8, 8);
      expect(state.selection.hasSelection).toBe(false);
      expect(state.searchQuery).toBe("world");
      expect(state.selection.text).toBe("");
    } finally {
      destroy();
    }
  });

  it("detects wikilinks under cursor", () => {
    const doc = "Check [[Target Note|My Alias]] for info";
    const pos = 14; // inside "Target Note"
    const { view, destroy } = createTestView(doc, { anchor: pos });

    try {
      view.posAtCoords = () => pos;
      const state = extractContextMenuState(view, 8, 8);
      expect(state.link).toEqual({
        type: "wikilink",
        text: "[[Target Note|My Alias]]",
        target: "Target Note",
        subpath: undefined,
      });
    } finally {
      destroy();
    }
  });

  it("detects standard markdown links", () => {
    const doc = "Visit [Basalt](https://example.com/basalt) here";
    const pos = 18; // inside url
    const { view, destroy } = createTestView(doc, { anchor: pos });

    try {
      view.posAtCoords = () => pos;
      const state = extractContextMenuState(view, 8, 8);
      expect(state.link).toEqual({
        type: "markdown",
        text: "[Basalt](https://example.com/basalt)",
        target: "https://example.com/basalt",
      });
    } finally {
      destroy();
    }
  });

  it("detects tables when inside table cells", () => {
    const doc = "| Name | Age |\n| --- | --- |\n| Alice | 30 |";
    const pos = 28; // inside "Alice"
    const { view, destroy } = createTestView(doc, { anchor: pos });

    try {
      view.posAtCoords = () => pos;
      const state = extractContextMenuState(view, 8, 8);
      expect(state.inTable).toBe(true);
    } finally {
      destroy();
    }
  });

  it("detects code blocks when inside fenced code", () => {
    const doc = "```typescript\nconst x = 42;\n```";
    const pos = 20; // inside "const x = 42;"
    const { view, destroy } = createTestView(doc, { anchor: pos });

    try {
      view.posAtCoords = () => pos;
      const state = extractContextMenuState(view, 8, 8);
      expect(state.inCodeBlock).toBe(true);
    } finally {
      destroy();
    }
  });

  it("detects read-only state via renderModeReading", () => {
    const doc = "Read only text";
    const { view, destroy } = createTestView(doc, { anchor: 2 }, [
      renderModeReading,
    ]);

    try {
      const state = extractContextMenuState(view, 0, 0);
      expect(state.isReadOnly).toBe(true);
    } finally {
      destroy();
    }
  });

  it("reconciles selection when clicking outside active selection", () => {
    const doc = "Line one\nLine two\nLine three";
    const { view, destroy } = createTestView(doc, { anchor: 0, head: 8 }); // select "Line one"

    try {
      // Mock posAtCoords to simulate clicking on line 3 (pos 19)
      view.posAtCoords = () => 19;
      reconcileSelection(view, 100, 100);
      expect(view.state.selection.main.from).toBe(19);
      expect(view.state.selection.main.empty).toBe(true);
    } finally {
      destroy();
    }
  });

  it("preserves selection when clicking inside active selection", () => {
    const doc = "Line one\nLine two\nLine three";
    const { view, destroy } = createTestView(doc, { anchor: 0, head: 8 }); // select "Line one"

    try {
      // Mock posAtCoords to simulate clicking inside selection (pos 4)
      view.posAtCoords = () => 4;
      reconcileSelection(view, 100, 100);
      expect(view.state.selection.main.from).toBe(0);
      expect(view.state.selection.main.to).toBe(8);
      expect(view.state.selection.main.empty).toBe(false);
    } finally {
      destroy();
    }
  });
  it("preserves selection when clicking within geometric bounding box of selection", () => {
    const doc = "Line one\nLine two\nLine three";
    const { view, destroy } = createTestView(doc, { anchor: 0, head: 8 });

    try {
      const selectionBg = document.createElement("div");
      selectionBg.className = "cm-selectionBackground";
      selectionBg.getBoundingClientRect = () =>
        ({
          left: 50,
          right: 150,
          top: 100,
          bottom: 120,
        }) as DOMRect;
      view.dom.appendChild(selectionBg);

      expect(isPointInsideSelection(view, 52, 110)).toBe(true);
      expect(isPointInsideSelection(view, 48, 110, 4)).toBe(true);

      // posAtCoords would return 20 (outside), but geometric hit test preserves selection
      view.posAtCoords = () => 20;
      reconcileSelection(view, 52, 110);
      expect(view.state.selection.main.empty).toBe(false);
      expect(view.state.selection.main.from).toBe(0);
      expect(view.state.selection.main.to).toBe(8);
    } finally {
      destroy();
    }
  });

  it("contextMenuExtension returns an extension", () => {
    const ext = contextMenuExtension(() => {});
    expect(ext).toBeDefined();
  });

  it("extracts spelling suggestions for misspelled prose words and skips excluded nodes and reading mode", () => {
    const lookup = {
      isWordMisspelled: (word: string) =>
        word === "speling" || word === "codexx" || word === "customtag",
      getWordSuggestions: (word: string) =>
        word === "speling"
          ? ["spelling", "spewing", "selling", "spleen", "spring", "extra"]
          : ["other"],
    };
    const doc = "This speling and `codexx` and #customtag here.";
    const prosePos = doc.indexOf("speling") + 2;
    const codePos = doc.indexOf("codexx") + 2;
    const tagPos = doc.indexOf("customtag") + 2;

    const { view, destroy } = createTestView(doc, { anchor: prosePos }, [
      spellcheckEnabledFacet.of(true),
      spellcheckLookupFacet.of(lookup),
    ]);
    try {
      view.posAtCoords = () => prosePos;
      const proseMenu = extractContextMenuState(view, 10, 10);
      expect(proseMenu.spelling).toEqual({
        word: "speling",
        from: doc.indexOf("speling"),
        to: doc.indexOf("speling") + "speling".length,
        suggestions: ["spelling", "spewing", "selling", "spleen", "spring"],
      });

      view.posAtCoords = () => codePos;
      expect(extractContextMenuState(view, 10, 10).spelling).toBeNull();

      view.posAtCoords = () => tagPos;
      expect(extractContextMenuState(view, 10, 10).spelling).toBeNull();
    } finally {
      destroy();
    }

    const reading = createTestView(doc, { anchor: prosePos }, [
      spellcheckEnabledFacet.of(true),
      spellcheckLookupFacet.of(lookup),
      renderModeReading,
    ]);
    try {
      reading.view.posAtCoords = () => prosePos;
      expect(extractContextMenuState(reading.view, 10, 10).spelling).toBeNull();
    } finally {
      reading.destroy();
    }
  });
});
