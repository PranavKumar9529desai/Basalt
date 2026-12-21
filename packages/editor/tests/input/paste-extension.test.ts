/**
 * Paste pipeline: selection replacement, multi-cursor, async paste safety
 * across tab switches (`view.setState`), and per-view Paste-As state.
 */
import { describe, expect, it, vi } from "vitest";
import {
  EditorSelection,
  EditorState,
  Transaction,
  type Extension,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  pasteExtension,
  type AmbiguousPasteResolver,
  type PasteCallbacks,
} from "../../src/input/paste-extension";

const MARKDOWN = "![shot](https://cdn.example.com/shot.png)";

function dispatchPaste(view: EditorView, data: Record<string, string>) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      getData: (type: string) => data[type] ?? "",
      items: [],
    },
  });
  view.contentDOM.dispatchEvent(event);
  return event;
}

interface FakeClipboardItem {
  type: string;
  getAsFile: () => File | null;
}

function dispatchPasteItems(view: EditorView, items: FakeClipboardItem[]) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: { getData: () => "", items },
  });
  view.contentDOM.dispatchEvent(event);
  return event;
}

/** The image path only reads `name` and `arrayBuffer`; jsdom's File is more
 *  than we need. */
function fakeImageFile(name: string): File {
  return {
    name,
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
  } as unknown as File;
}

function makeView(extensions: Extension[], doc = "") {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({ doc, extensions }),
    parent,
  });
  return { view, parent };
}

/** What the desktop controller does on a tab switch: swap the whole state. */
function switchDocument(
  view: EditorView,
  extensions: Extension[],
  doc: string,
) {
  view.setState(EditorState.create({ doc, extensions }));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Flush the microtasks and timers of a resolved paste chain. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function captureTransactions() {
  const transactions: Transaction[] = [];
  const extension = EditorView.updateListener.of((update) => {
    transactions.push(...update.transactions);
  });
  return { extension, transactions };
}

/** Run `body` while capturing unhandled promise rejections it triggers. */
async function captureUnhandledRejections(body: () => Promise<void>) {
  const seen: unknown[] = [];
  const listener = (reason: unknown) => seen.push(reason);
  process.on("unhandledRejection", listener);
  try {
    await body();
  } finally {
    process.off("unhandledRejection", listener);
  }
  return seen;
}

describe("paste extension landed span", () => {
  it("reports the Markdown upgrade's range and text", async () => {
    const onPasteLanded = vi.fn();
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({
        doc: "",
        extensions: [
          pasteExtension({
            onPasteHtml: async () => MARKDOWN,
            onPasteLanded,
          }),
        ],
      }),
      parent,
    });

    dispatchPaste(view, {
      "text/plain": "shot",
      "text/html": "<p>shot</p>",
    });

    await vi.waitFor(() => {
      expect(onPasteLanded).toHaveBeenCalled();
    });
    const [span, text] = onPasteLanded.mock.calls[0] as [
      { from: number; to: number },
      string,
    ];
    expect(text).toBe(MARKDOWN);
    expect(view.state.doc.toString()).toBe(MARKDOWN);
    expect(span).toEqual({ from: 0, to: MARKDOWN.length });

    view.destroy();
    parent.remove();
  });

  it("reports the alternative when Paste-As swaps the flavor", async () => {
    const onPasteLanded = vi.fn();
    let resolveChoice: ((id: "plain-text" | null) => void) | undefined;
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({
        doc: "",
        extensions: [
          pasteExtension({
            onPasteHtml: async () => MARKDOWN,
            onPasteLanded,
            // Ambiguity needs two distinct flavors and a picker to resolve it.
            onAmbiguousPaste: (_request, resolve) => {
              resolveChoice = resolve;
            },
          }),
        ],
      }),
      parent,
    });

    dispatchPaste(view, {
      "text/plain": "shot",
      "text/html": "<p>shot</p>",
    });
    await vi.waitFor(() => {
      expect(resolveChoice).toBeTypeOf("function");
    });
    onPasteLanded.mockClear();
    resolveChoice?.("plain-text");

    expect(onPasteLanded).toHaveBeenCalledWith(
      { from: 0, to: "shot".length },
      "shot",
    );

    view.destroy();
    parent.remove();
  });
});

describe("paste dispatch", () => {
  it("replaces the selection, advances the cursor, and tags input.paste", () => {
    const { extension, transactions } = captureTransactions();
    const { view, parent } = makeView(
      [pasteExtension({ urlLinkFormatter: () => null }), extension],
      "hello world",
    );
    view.dispatch({ selection: { anchor: 0, head: 5 } });
    transactions.length = 0;

    dispatchPaste(view, { "text/plain": "bye" });

    expect(view.state.doc.toString()).toBe("bye world");
    expect(view.state.selection.main.head).toBe(3);
    expect(transactions).toHaveLength(1);
    expect(transactions[0].annotation(Transaction.userEvent)).toBe(
      "input.paste",
    );

    view.destroy();
    parent.remove();
  });

  it("replaces every selected range for a multi-cursor paste", () => {
    const { view, parent } = makeView(
      [
        EditorState.allowMultipleSelections.of(true),
        pasteExtension({ urlLinkFormatter: () => null }),
      ],
      "aa bb cc",
    );
    view.dispatch({
      selection: EditorSelection.create([
        EditorSelection.range(0, 2),
        EditorSelection.range(6, 8),
      ]),
    });

    dispatchPaste(view, { "text/plain": "XY" });

    expect(view.state.doc.toString()).toBe("XY bb XY");
    expect(view.state.selection.ranges.map((range) => range.head)).toEqual([
      2, 8,
    ]);

    view.destroy();
    parent.remove();
  });

  it("places the caret after the provisional plain HTML insert", async () => {
    const html = deferred<string | null>();
    const onPasteHtml = vi.fn(() => html.promise);
    const { view, parent } = makeView([pasteExtension({ onPasteHtml })]);

    dispatchPaste(view, { "text/plain": "shot", "text/html": "<p>shot</p>" });

    expect(view.state.doc.toString()).toBe("shot");
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe("shot".length);

    html.resolve(null);
    await settle();
    view.destroy();
    parent.remove();
  });

  it("places the caret after the Markdown upgrade", async () => {
    const { view, parent } = makeView([
      pasteExtension({ onPasteHtml: async () => MARKDOWN }),
    ]);

    dispatchPaste(view, { "text/plain": "shot", "text/html": "<p>shot</p>" });
    await vi.waitFor(() => {
      expect(view.state.doc.toString()).toBe(MARKDOWN);
    });
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe(MARKDOWN.length);

    view.destroy();
    parent.remove();
  });

  it("places the caret after a Markdown insert when plain was empty", async () => {
    const { view, parent } = makeView([
      pasteExtension({ onPasteHtml: async () => MARKDOWN }),
    ]);

    dispatchPaste(view, { "text/html": "<p>shot</p>" });
    await vi.waitFor(() => {
      expect(view.state.doc.toString()).toBe(MARKDOWN);
    });
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe(MARKDOWN.length);

    view.destroy();
    parent.remove();
  });

  it("places the caret after a smart URL wrap", () => {
    const urlLinkFormatter = vi.fn(
      (url: string, selected: string) => `[${selected}](${url})`,
    );
    const { view, parent } = makeView(
      [pasteExtension({ urlLinkFormatter })],
      "click me",
    );
    view.dispatch({ selection: { anchor: 0, head: 5 } });

    dispatchPaste(view, { "text/plain": "https://example.com" });

    const insert = "[click](https://example.com)";
    expect(view.state.doc.toString()).toBe(`${insert} me`);
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe(insert.length);

    view.destroy();
    parent.remove();
  });

  it("image paste replaces the selection", async () => {
    const onPasteImage = vi.fn(async () => "assets/shot.png");
    const { view, parent } = makeView(
      [pasteExtension({ onPasteImage })],
      "keep me",
    );
    view.dispatch({ selection: { anchor: 0, head: 4 } });

    dispatchPasteItems(view, [
      { type: "image/png", getAsFile: () => fakeImageFile("shot.png") },
    ]);

    const insert = "![[assets/shot.png]]";
    await vi.waitFor(() => {
      expect(view.state.doc.toString()).toBe(`${insert} me`);
    });
    expect(view.state.selection.main.head).toBe(insert.length);

    view.destroy();
    parent.remove();
  });

  it("file paste replaces the selection", async () => {
    const onPasteFile = vi.fn(async () => "[[report.pdf]]");
    const { view, parent } = makeView(
      [pasteExtension({ onPasteFile })],
      "keep me",
    );
    view.dispatch({ selection: { anchor: 5, head: 7 } });

    dispatchPaste(view, { "text/uri-list": "file:///tmp/report.pdf" });

    await vi.waitFor(() => {
      expect(view.state.doc.toString()).toBe("keep [[report.pdf]]");
    });

    view.destroy();
    parent.remove();
  });
});

describe("async paste safety", () => {
  it("drops an image paste that resolves after a tab switch", async () => {
    const image = deferred<string | null>();
    const onPasteImage = vi.fn(() => image.promise);
    const extensions = [pasteExtension({ onPasteImage })];
    const { view, parent } = makeView(extensions, "first");

    dispatchPasteItems(view, [
      { type: "image/png", getAsFile: () => fakeImageFile("shot.png") },
    ]);
    switchDocument(view, extensions, "second");
    image.resolve("assets/shot.png");
    await settle();

    expect(view.state.doc.toString()).toBe("second");

    view.destroy();
    parent.remove();
  });

  it("drops a file paste that resolves after a tab switch", async () => {
    const file = deferred<string | null>();
    const onPasteFile = vi.fn(() => file.promise);
    const extensions = [pasteExtension({ onPasteFile })];
    const { view, parent } = makeView(extensions, "first");

    dispatchPaste(view, { "text/uri-list": "file:///tmp/report.pdf" });
    switchDocument(view, extensions, "second");
    file.resolve("[[report.pdf]]");
    await settle();

    expect(view.state.doc.toString()).toBe("second");

    view.destroy();
    parent.remove();
  });

  it("drops an HTML upgrade that resolves after a tab switch", async () => {
    const html = deferred<string | null>();
    const onPasteHtml = vi.fn(() => html.promise);
    const onPasteLanded = vi.fn();
    const extensions = [pasteExtension({ onPasteHtml, onPasteLanded })];
    const { view, parent } = makeView(extensions);

    dispatchPaste(view, { "text/plain": "shot", "text/html": "<p>shot</p>" });
    expect(view.state.doc.toString()).toBe("shot");
    switchDocument(view, extensions, "second");
    html.resolve(MARKDOWN);
    await settle();

    expect(view.state.doc.toString()).toBe("second");
    expect(onPasteLanded).not.toHaveBeenCalled();

    view.destroy();
    parent.remove();
  });

  it("lands an async paste in a detached view (jsdom)", async () => {
    const onPasteFile = vi.fn(async () => "[[report.pdf]]");
    const view = new EditorView({
      state: EditorState.create({
        doc: "",
        extensions: [pasteExtension({ onPasteFile })],
      }),
    });

    dispatchPaste(view, { "text/uri-list": "file:///tmp/report.pdf" });
    await vi.waitFor(() => {
      expect(view.state.doc.toString()).toBe("[[report.pdf]]");
    });

    view.destroy();
  });

  it("a plain-text paste cancels an in-flight image paste", async () => {
    const image = deferred<string | null>();
    const onPasteImage = vi.fn(() => image.promise);
    const { view, parent } = makeView([pasteExtension({ onPasteImage })]);

    dispatchPasteItems(view, [
      { type: "image/png", getAsFile: () => fakeImageFile("shot.png") },
    ]);
    dispatchPaste(view, { "text/plain": "typed" });
    expect(view.state.doc.toString()).toBe("typed");

    image.resolve("assets/shot.png");
    await settle();

    expect(view.state.doc.toString()).toBe("typed");

    view.destroy();
    parent.remove();
  });

  it("a smart URL wrap cancels an in-flight file paste", async () => {
    const file = deferred<string | null>();
    const onPasteFile = vi.fn(() => file.promise);
    const urlLinkFormatter = (url: string, selected: string) =>
      `[${selected}](${url})`;
    const { view, parent } = makeView(
      [pasteExtension({ onPasteFile, urlLinkFormatter })],
      "hello",
    );
    view.dispatch({ selection: { anchor: 0, head: 5 } });

    dispatchPaste(view, { "text/uri-list": "file:///tmp/report.pdf" });
    dispatchPaste(view, { "text/plain": "https://example.com" });

    const wrapped = "[hello](https://example.com)";
    expect(view.state.doc.toString()).toBe(wrapped);

    file.resolve("[[report.pdf]]");
    await settle();

    expect(view.state.doc.toString()).toBe(wrapped);

    view.destroy();
    parent.remove();
  });
});

describe("async paste failures", () => {
  it("swallows a rejected image paste", async () => {
    const onPasteImage = vi.fn(async () => {
      throw new Error("ipc down");
    });
    const { view, parent } = makeView([pasteExtension({ onPasteImage })]);

    const seen = await captureUnhandledRejections(async () => {
      dispatchPasteItems(view, [
        { type: "image/png", getAsFile: () => fakeImageFile("shot.png") },
      ]);
      await settle();
    });

    expect(seen).toEqual([]);
    expect(view.state.doc.toString()).toBe("");

    view.destroy();
    parent.remove();
  });

  it("falls back to the plain text when a file paste rejects", async () => {
    const onPasteFile = vi.fn(async () => {
      throw new Error("ipc down");
    });
    const { view, parent } = makeView([pasteExtension({ onPasteFile })]);

    const seen = await captureUnhandledRejections(async () => {
      dispatchPaste(view, {
        "text/uri-list": "file:///tmp/report.pdf",
        "text/plain": "report",
      });
      await settle();
    });

    expect(seen).toEqual([]);
    expect(view.state.doc.toString()).toBe("report");
    expect(view.state.selection.main.head).toBe("report".length);

    view.destroy();
    parent.remove();
  });

  it("keeps the provisional plain when the HTML conversion rejects", async () => {
    const onPasteHtml = vi.fn(async () => {
      throw new Error("ipc down");
    });
    const { view, parent } = makeView([pasteExtension({ onPasteHtml })]);

    const seen = await captureUnhandledRejections(async () => {
      dispatchPaste(view, {
        "text/plain": "shot",
        "text/html": "<p>shot</p>",
      });
      await settle();
    });

    expect(seen).toEqual([]);
    expect(view.state.doc.toString()).toBe("shot");
    expect(view.state.selection.main.head).toBe("shot".length);

    view.destroy();
    parent.remove();
  });

  it("keeps the selection when a file paste resolves empty with no plain text", async () => {
    const onPasteFile = vi.fn(async () => null);
    const { view, parent } = makeView(
      [pasteExtension({ onPasteFile })],
      "keep me",
    );
    view.dispatch({ selection: { anchor: 0, head: 4 } });

    dispatchPaste(view, { "text/uri-list": "file:///tmp/report.pdf" });
    await settle();

    expect(view.state.doc.toString()).toBe("keep me");
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(4);

    view.destroy();
    parent.remove();
  });
});

describe("per-view Paste-As state", () => {
  it("keeps pending offers independent between split panes", async () => {
    const resolvers: AmbiguousPasteResolver[] = [];
    const paneCallbacks = (): PasteCallbacks => ({
      onPasteHtml: async () => MARKDOWN,
      onAmbiguousPaste: (_request, resolve) => {
        resolvers.push(resolve);
      },
    });
    const paneA = makeView([pasteExtension(paneCallbacks())]);
    const paneB = makeView([pasteExtension(paneCallbacks())]);

    dispatchPaste(paneA.view, {
      "text/plain": "shot",
      "text/html": "<p>shot</p>",
    });
    await vi.waitFor(() => expect(resolvers).toHaveLength(1));
    dispatchPaste(paneB.view, {
      "text/plain": "shot",
      "text/html": "<p>shot</p>",
    });
    await vi.waitFor(() => expect(resolvers).toHaveLength(2));

    // Pane B's paste must not have superseded pane A's outstanding offer.
    resolvers[0]("plain-text");

    expect(paneA.view.state.doc.toString()).toBe("shot");
    expect(paneB.view.state.doc.toString()).toBe(MARKDOWN);

    paneA.view.destroy();
    paneA.parent.remove();
    paneB.view.destroy();
    paneB.parent.remove();
  });

  it("places the caret after the swap and tags it input.paste", async () => {
    let resolveChoice: AmbiguousPasteResolver | undefined;
    const { extension, transactions } = captureTransactions();
    const { view, parent } = makeView([
      pasteExtension({
        onPasteHtml: async () => MARKDOWN,
        onAmbiguousPaste: (_request, resolve) => {
          resolveChoice = resolve;
        },
      }),
      extension,
    ]);

    dispatchPaste(view, { "text/plain": "shot", "text/html": "<p>shot</p>" });
    await vi.waitFor(() => expect(resolveChoice).toBeTypeOf("function"));
    transactions.length = 0;
    resolveChoice?.("plain-text");

    expect(view.state.doc.toString()).toBe("shot");
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe("shot".length);
    expect(transactions).toHaveLength(1);
    expect(transactions[0].annotation(Transaction.userEvent)).toBe(
      "input.paste",
    );

    view.destroy();
    parent.remove();
  });
});

describe("read-only", () => {
  it("declines paste without dispatching", () => {
    const onPasteHtml = vi.fn(async () => MARKDOWN);
    const { view, parent } = makeView(
      [EditorState.readOnly.of(true), pasteExtension({ onPasteHtml })],
      "locked",
    );
    const dispatch = vi.spyOn(view, "dispatch");

    dispatchPaste(view, { "text/plain": "x", "text/html": "<p>x</p>" });

    expect(dispatch).not.toHaveBeenCalled();
    expect(onPasteHtml).not.toHaveBeenCalled();
    expect(view.state.doc.toString()).toBe("locked");

    view.destroy();
    parent.remove();
  });

  it("declines paste when the view is not editable", () => {
    const onPasteHtml = vi.fn(async () => MARKDOWN);
    const { view, parent } = makeView(
      [EditorView.editable.of(false), pasteExtension({ onPasteHtml })],
      "locked",
    );

    dispatchPaste(view, { "text/html": "<p>x</p>" });

    expect(onPasteHtml).not.toHaveBeenCalled();
    expect(view.state.doc.toString()).toBe("locked");

    view.destroy();
    parent.remove();
  });
});
