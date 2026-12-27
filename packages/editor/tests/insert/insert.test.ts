import { describe, expect, it, vi } from "vitest";
import { history, undo } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createBasaltGrammar } from "../../src/syntax/registry";
import { insertHostFacet } from "../../src/insert/host";
import {
  INSERT_CATALOGUE,
  insertGateExtensions,
  insertMenuEntries,
  invokeInsert,
  slashGateOpen,
  slashLatchField,
  slashTokenAt,
  searchInsertEntries,
  tableSourceForSize,
} from "../../src/insert";
import {
  compositionExtension,
  compositionField,
  setComposing,
} from "../../src/preview/composition";
import { insertMenuExtension } from "../../src/suggestions/slash-menu";
import { composerSessionField } from "../../src/composer/session";
import { composerExtension } from "../../src/composer/plugin";
import { editorCapabilitiesExtension } from "../../src/capabilities";
import { renderModeFacet, type RenderMode } from "../../src/preview/render-mode";
import type { ComposerResolve, ComposerStepRequest } from "../../src/composer/types";

// jsdom lacks Range layout; CodeMirror's measure pass calls getClientRects.
if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

interface Harness {
  view: EditorView;
  published: Array<{ request: ComposerStepRequest; resolve: ComposerResolve }>;
}

function createEditor(
  doc: string,
  pos = doc.length,
  opts: { mode?: RenderMode; extensions?: Extension[] } = {},
): Harness {
  const published: Harness["published"] = [];
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: pos },
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
        history(),
        editorCapabilitiesExtension,
        renderModeFacet.of(opts.mode ?? "live"),
        composerSessionField,
        composerExtension({
          onComposerStep: (request, resolve) => published.push({ request, resolve }),
          onComposerClose: () => {},
        }),
        compositionExtension,
        slashLatchField,
        insertMenuExtension,
        ...(opts.extensions ?? []),
      ],
    }),
  });
  return { view, published };
}

const slash = (from: number, to: number) => ({ kind: "slash" as const, token: { from, to } });
const menu = { kind: "menu" as const };

describe("insert catalogue", () => {
  it("has unique ids, one Task entry in Basic, and the six menu rows", () => {
    const ids = INSERT_CATALOGUE.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    const task = INSERT_CATALOGUE.find((entry) => entry.id === "task-list")!;
    expect(task.groups).toEqual(["basic"]);
    expect(insertMenuEntries().map((entry) => entry.id)).toEqual([
      "footnote",
      "table",
      "callout",
      "horizontal-rule",
      "code-block",
      "math-block",
    ]);
  });

  it("searches labels and aliases fuzzily, spaces included", () => {
    expect(searchInsertEntries("h1")[0]?.id).toBe("heading-1");
    expect(searchInsertEntries("todo").map((e) => e.id)).toContain("task-list");
    expect(searchInsertEntries("code block").map((e) => e.id)).toContain("code-block");
    expect(searchInsertEntries("hr").map((e) => e.id)).toContain("horizontal-rule");
    expect(searchInsertEntries("zzzz")).toEqual([]);
  });
});

describe("menu invocation (existing Insert ▸ behaviour)", () => {
  it("separates a block from a paragraph with a blank line", () => {
    const { view } = createEditor("text");
    expect(invokeInsert(view, "horizontal-rule", menu)).toBe(true);
    expect(view.state.doc.toString()).toBe("text\n\n---");
  });

  it("reuses the current empty line and puts the caret inside the construct", () => {
    const { view } = createEditor("");
    invokeInsert(view, "code-block", menu);
    expect(view.state.doc.toString()).toBe("```\n\n```");
    expect(view.state.selection.main.head).toBe(4);

    const callout = createEditor("").view;
    invokeInsert(callout, "callout", menu);
    expect(callout.state.doc.toString()).toBe("> [!note]\n> ");
    expect(callout.state.selection.main.head).toBe(12);
  });

  it("numbers footnotes and appends their definitions", () => {
    const { view } = createEditor("one two", 3);
    invokeInsert(view, "footnote", menu);
    expect(view.state.doc.toString()).toBe("one[^1] two\n\n[^1]: ");
    expect(view.state.selection.main.head).toBe(view.state.doc.length);
  });
});

describe("slash invocation placement", () => {
  it("replaces a bare line's markers and token", () => {
    const { view } = createEditor("/h1");
    expect(invokeInsert(view, "heading-1", slash(0, 3))).toBe(true);
    expect(view.state.doc.toString()).toBe("# ");
    expect(view.state.selection.main.head).toBe(2);

    const marked = createEditor("- /h1").view;
    invokeInsert(marked, "heading-1", slash(2, 5));
    expect(marked.state.doc.toString()).toBe("# ");
  });

  it("keeps a blockquote container prefix", () => {
    const { view } = createEditor("> /h1");
    invokeInsert(view, "heading-1", slash(2, 5));
    expect(view.state.doc.toString()).toBe("> # ");
  });

  it("is off inside frontmatter, on just after it", () => {
    const doc = "---\ntitle: /h1\n---\n";
    const { view } = createEditor(doc, 15);
    expect(invokeInsert(view, "heading-1", slash(12, 15))).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);

    const body = "---\ntitle: x\n---\n/h1";
    const after = createEditor(body).view;
    expect(invokeInsert(after, "heading-1", slash(body.length - 3, body.length))).toBe(true);
  });

  it("keeps real text intact and puts the block on the next line", () => {
    const { view } = createEditor("hello /h1");
    invokeInsert(view, "heading-1", slash(6, 9));
    expect(view.state.doc.toString()).toBe("hello \n# ");
    expect(view.state.selection.main.head).toBe(9);
  });

  it("text entry strips markers and token to a paragraph", () => {
    const { view } = createEditor("# hello /text");
    invokeInsert(view, "text", slash(8, 13));
    expect(view.state.doc.toString()).toBe("hello ");
  });

  it("is one undo step", () => {
    const { view } = createEditor("/h1");
    invokeInsert(view, "heading-1", slash(0, 3));
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("/h1");
  });

  it("link writes [[ at the token", async () => {
    const { view } = createEditor("/link");
    invokeInsert(view, "link", slash(0, 5));
    expect(view.state.doc.toString()).toBe("[[");
    await Promise.resolve();
  });
});

describe("slash gating", () => {
  it("never triggers mid-word", () => {
    const { view } = createEditor("a/b", 3);
    expect(slashTokenAt(view.state, 3)).toBeNull();
    const url = createEditor("https://x", 9).view;
    expect(slashTokenAt(url.state, 9)).toBeNull();
  });

  it("is off in reading mode and inside code fences, on in source", () => {
    const reading = createEditor("/h1", 3, { mode: "reading" }).view;
    expect(invokeInsert(reading, "heading-1", slash(0, 3))).toBe(false);

    const fenced = createEditor("```\n/h1\n```", 7).view;
    expect(invokeInsert(fenced, "heading-1", slash(4, 7))).toBe(false);

    const source = createEditor("/h1", 3, { mode: "source" }).view;
    expect(invokeInsert(source, "heading-1", slash(0, 3))).toBe(true);
  });

  it("is off while composing", () => {
    const { view } = createEditor("/h1");
    view.dispatch({ effects: setComposing.of(true) });
    expect(view.state.field(compositionField)).toBe(true);
    expect(invokeInsert(view, "heading-1", slash(0, 3))).toBe(false);
    expect(view.state.doc.toString()).toBe("/h1");
  });

  it("mounts the canonical composition field through insertGateExtensions alone", () => {
    // A standalone editor (suggestions without livePreviewPlugin) gets the
    // same composition source the preview engine mounts; CM deduplicates it.
    const state = EditorState.create({
      doc: "/h1",
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
        renderModeFacet.of("live"),
        ...insertGateExtensions,
      ],
    });
    expect(slashGateOpen(state, 0)).toBe(true);
    const composing = state.update({ effects: setComposing.of(true) }).state;
    expect(composing.field(compositionField)).toBe(true);
    expect(slashGateOpen(composing, 0)).toBe(false);
  });
});

describe("slash menu (presenter)", () => {
  let current: EditorView | null = null;
  const menu = () => current?.dom.querySelector(".basalt-insert-menu") ?? null;
  const labels = () =>
    [...(menu()?.querySelectorAll(".basalt-insert-label") ?? [])].map(
      (node) => node.textContent,
    );
  const cells = () => menu()?.querySelectorAll(".basalt-insert-cell").length ?? 0;
  const selected = () =>
    menu()
      ?.querySelector(".is-selected")
      ?.getAttribute("aria-label") ??
    menu()?.querySelector(".basalt-insert-row.is-selected .basalt-insert-label")
      ?.textContent ??
    null;

  async function focused(doc: string, mode: RenderMode = "live") {
    const harness = createEditor(doc, doc.length, { mode });
    current = harness.view;
    // jsdom has no real focus; CM's hasFocus reads these two.
    Object.defineProperty(document, "activeElement", {
      configurable: true,
      get: () => harness.view.contentDOM,
    });
    document.hasFocus = () => true;
    await new Promise((resolve) => setTimeout(resolve, 0));
    return harness;
  }
  function type(view: EditorView, text: string) {
    const head = view.state.selection.main.head;
    view.dispatch({
      changes: { from: head, insert: text },
      selection: { anchor: head + text.length },
      userEvent: "input.type",
    });
  }
  function key(view: EditorView, name: string): boolean {
    const event = new KeyboardEvent("keydown", {
      key: name,
      bubbles: true,
      cancelable: true,
    });
    view.contentDOM.dispatchEvent(event);
    return event.defaultPrevented;
  }

  afterEach(() => {
    menu()?.remove();
    current = null;
  });

  it("opens unfiltered as a Basic icon grid plus Common rows", async () => {
    const { view } = await focused("");
    type(view, "/");
    expect(menu()).not.toBeNull();
    expect(cells()).toBe(17);
    // Image needs host capabilities; this harness has no insert host facet.
    // Task list lives in Basic only, so Common carries Table alone.
    expect(labels()).toEqual(["Table"]);
    const titles = [
      ...menu()!.querySelectorAll(".basalt-insert-section-title"),
    ].map((node) => node.textContent);
    expect(titles).toEqual(["Basic", "Common"]);
    view.destroy();
  });

  it("switches to a flat filtered list and keeps spaces in the query", async () => {
    const { view } = await focused("");
    type(view, "/code block");
    expect(cells()).toBe(0);
    expect(labels()[0]).toBe("Code block");
    view.destroy();
  });

  it("closes on zero matches", async () => {
    const { view } = await focused("");
    type(view, "/zzz");
    expect(menu()).toBeNull();
    view.destroy();
  });

  it("inserts the selected entry on Enter and closes", async () => {
    const { view } = await focused("");
    type(view, "/h1");
    expect(key(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("# ");
    expect(menu()).toBeNull();
    view.destroy();
  });

  it("moves through the grid in two dimensions", async () => {
    const { view } = await focused("");
    type(view, "/");
    expect(selected()).toBe("Heading 1");
    key(view, "ArrowDown");
    expect(selected()).toBe("Numbered list");
    key(view, "ArrowUp");
    expect(selected()).toBe("Heading 1");
    key(view, "ArrowRight");
    expect(selected()).toBe("Heading 2");
    view.destroy();
  });

  it("moves through the filtered list with up/down", async () => {
    const { view } = await focused("");
    type(view, "/ta");
    const first = selected();
    key(view, "ArrowDown");
    expect(selected()).not.toBe(first);
    key(view, "ArrowUp");
    expect(selected()).toBe(first);
    view.destroy();
  });

  it("opens the table picker from the Common row", async () => {
    const { view, published } = await focused("");
    type(view, "/");
    const rows = [...menu()!.querySelectorAll<HTMLElement>(".basalt-insert-row")];
    const tableRow = rows.find(
      (row) => row.querySelector(".basalt-insert-label")?.textContent === "Table",
    )!;
    expect(tableRow.querySelector(".basalt-insert-hint")).toBeNull();
    tableRow.click();
    expect(published.at(-1)?.request.step.title).toBe("Insert table");
    expect(view.state.doc.toString()).toBe("/");
    view.destroy();
  });

  it("Esc latches the token; deleting it lets a fresh slash reopen", async () => {
    const { view } = await focused("");
    type(view, "/h1");
    expect(key(view, "Escape")).toBe(true);
    expect(menu()).toBeNull();
    type(view, "x");
    expect(menu()).toBeNull();
    for (let i = 0; i < 4; i++) {
      const head = view.state.selection.main.head;
      view.dispatch({ changes: { from: head - 1, to: head } });
    }
    type(view, "/");
    expect(menu()).not.toBeNull();
    view.destroy();
  });

  it("stays closed while composing, in reading mode, and mid-word", async () => {
    const composing = await focused("");
    composing.view.dispatch({ effects: setComposing.of(true) });
    type(composing.view, "/");
    expect(menu()).toBeNull();
    composing.view.destroy();

    const reading = await focused("", "reading");
    type(reading.view, "/");
    expect(menu()).toBeNull();
    reading.view.destroy();

    const word = await focused("a");
    type(word.view, "/b");
    expect(menu()).toBeNull();
    word.view.destroy();
  });
});

describe("table size picker", () => {
  it("treats the size as a plain matrix: 1 x 1 is a header-only table", () => {
    expect(tableSourceForSize("1x1")).toBe("|  |\n| --- |");
    // M matrix rows serialize to M + 1 lines: the delimiter line is syntax.
    expect(tableSourceForSize("3x3")?.split("\n")).toHaveLength(4);
    expect(tableSourceForSize("0x3")).toBeNull();
    expect(tableSourceForSize("9x3")).toBeNull();
  });

  it("slash origin: token stays while open, commit writes NxM in one undo", () => {
    const { view, published } = createEditor("/table");
    expect(invokeInsert(view, "table", slash(0, 6))).toBe(true);
    expect(view.state.doc.toString()).toBe("/table");
    const step = view.state.field(composerSessionField, false)?.session?.step;
    expect(step?.surface).toBe("grid");
    expect(step?.title).toBe("Insert table");
    expect(step?.value).toBe("3x3");
    expect(step?.options).toHaveLength(80);

    published[published.length - 1]!.resolve("2x3");
    expect(view.state.doc.toString()).toBe("|  |  |\n| --- | --- |\n|  |  |\n|  |  |");
    expect(view.state.selection.main.head).toBe(2);
    expect(view.state.field(composerSessionField, false)?.session).toBeNull();
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("/table");
  });

  it("slash origin Esc closes the picker with the token untouched", () => {
    const { view, published } = createEditor("/table");
    invokeInsert(view, "table", slash(0, 6));
    published[published.length - 1]!.resolve(null);
    expect(view.state.doc.toString()).toBe("/table");
    expect(view.state.field(composerSessionField, false)?.session).toBeNull();
  });

  it("rejects a commit when the token was rewritten while the picker was open", () => {
    const { view, published } = createEditor("/table");
    invokeInsert(view, "table", slash(0, 6));
    view.dispatch({ changes: { from: 6, insert: "s" } }); // "/tables"
    published[published.length - 1]!.resolve("2x3");
    expect(view.state.doc.toString()).toBe("/tables");
    expect(view.state.field(composerSessionField, false)?.session).toBeNull();
  });

  it("menu origin appends with a blank-line gap", () => {
    const { view, published } = createEditor("text");
    expect(invokeInsert(view, "table", menu)).toBe(true);
    published[published.length - 1]!.resolve("1x2");
    expect(view.state.doc.toString()).toBe("text\n\n|  |\n| --- |\n|  |");
  });

  it("menu origin with a picked size inserts without opening the prompt", () => {
    const { view, published } = createEditor("text");
    expect(invokeInsert(view, "table", menu, "2x2")).toBe(true);
    expect(published).toHaveLength(0);
    expect(view.state.doc.toString()).toBe(
      "text\n\n|  |  |\n| --- | --- |\n|  |  |",
    );
    expect(view.state.field(composerSessionField, false)?.session).toBeNull();
  });
});

describe("image entry", () => {
  it("picks, saves through the paste path, and embeds", async () => {
    const saveImage = vi.fn(async () => "_attachments/pic.png");
    const { view } = createEditor("", 0, {
      extensions: [
        insertHostFacet.of({
          pickImage: async () => ({ data: new Uint8Array([1]), filename: "pic.png" }),
          saveImage,
        }),
      ],
    });
    expect(invokeInsert(view, "image", menu)).toBe(true);
    await vi.waitFor(() => expect(view.state.doc.toString()).toBe("![[_attachments/pic.png]]"));
    expect(saveImage).toHaveBeenCalledOnce();
  });

  it("cancelled picker writes nothing", async () => {
    const { view } = createEditor("/img", 4, {
      extensions: [
        insertHostFacet.of({
          pickImage: async () => null,
          saveImage: async () => "_attachments/x.png",
        }),
      ],
    });
    invokeInsert(view, "image", slash(0, 4));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.state.doc.toString()).toBe("/img");
  });
});
