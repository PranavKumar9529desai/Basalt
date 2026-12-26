import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import { EditorState } from "@codemirror/state";
import { findActiveMarkdownEditor } from "@workspace/editor";
import {
  createTemplatesPresentation,
  type TemplatesPresentation,
} from "../store";
import { insertTemplate } from "./commands";

const { hostCall } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => "");
  return { hostCall };
});

vi.mock("@workspace/editor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/editor")>()),
  findActiveMarkdownEditor: vi.fn(),
}));

const TEMPLATE = "---\ntags: [a]\n---\n\n# {{title}}\n\nbody";
const BLOCK = "---\ntags: [a]\n---\n\n";
const BODY = "# Untitled\n\nbody";

interface Spec {
  changes: { from: number; to?: number; insert?: string };
  selection?: { anchor: number };
}

function viewFor(doc: string, cursor = doc.length) {
  const state = EditorState.create({ doc, selection: { anchor: cursor } });
  const dispatches: Spec[] = [];
  const view = {
    state,
    dispatch: vi.fn((spec: Spec) => {
      dispatches.push(spec);
    }),
  };
  return { view, dispatches };
}

function applyAll(doc: string, dispatches: Spec[]): string {
  let text = doc;
  for (const { changes } of dispatches) {
    text =
      text.slice(0, changes.from) +
      (changes.insert ?? "") +
      text.slice(changes.to ?? changes.from);
  }
  return text;
}

let templates: TemplatesPresentation;

async function insertInto(raw: string) {
  const doc = raw.replace(/\r\n/g, "\n");
  const { view, dispatches } = viewFor(doc);
  (findActiveMarkdownEditor as unknown as Mock).mockReturnValue(view);
  await insertTemplate("daily.md", templates);
  return { dispatches, text: applyAll(doc, dispatches) };
}

describe("insertTemplate strict frontmatter detection", () => {
  beforeEach(() => {
    templates = createTemplatesPresentation({
      listTemplateNames: () =>
        hostCall("list_templates").then((value) => value as string[]),
      readTemplate: (name) =>
        hostCall("read_template", { name }).then((value) => value as string),
    });
    hostCall.mockReset();
    (findActiveMarkdownEditor as unknown as Mock).mockReset();
    hostCall.mockResolvedValue(TEMPLATE);
  });

  afterEach(() => {
    templates.dispose();
  });

  it("keeps a canonical block and inserts only the template body", async () => {
    const doc = "---\ntitle: Mine\n---\n\nOld body";
    const { dispatches, text } = await insertInto(doc);
    expect(dispatches).toHaveLength(1);
    expect(text).toBe(`${doc}${BODY}`);
    expect(text.startsWith("---\ntags:")).toBe(false);
  });

  it("keeps a CRLF block (EditorState-normalized) in place", async () => {
    const doc = "---\r\ntitle: Mine\r\n---\r\n\r\nOld body\r\n";
    const normalized = doc.replace(/\r\n/g, "\n");
    const { dispatches, text } = await insertInto(doc);
    expect(dispatches).toHaveLength(1);
    expect(text).toBe(`${normalized}${BODY}`);
    expect(text.startsWith("---\ntags:")).toBe(false);
  });

  it("keeps a BOM block in place", async () => {
    const doc = "\uFEFF---\ntitle: Mine\n---\n\nOld body";
    const { text } = await insertInto(doc);
    expect(text).toBe(`${doc}${BODY}`);
    expect(text.startsWith("\uFEFF---\ntitle: Mine")).toBe(true);
  });

  it("hoists the template block when the note's opener is padded", async () => {
    const doc = "--- \ntitle: Mine\n---\n\nOld body";
    const { dispatches, text } = await insertInto(doc);
    expect(dispatches).toHaveLength(2);
    expect(text).toBe(`${BLOCK}${doc}${BODY}`);
  });

  it("hoists when the note starts with four dashes", async () => {
    const doc = "----\ntitle: Mine\n----\nbody\n";
    const { dispatches, text } = await insertInto(doc);
    expect(dispatches).toHaveLength(2);
    expect(text).toBe(`${BLOCK}${doc}${BODY}`);
  });

  it("treats an unclosed strict opener as existing frontmatter", async () => {
    const doc = "---\ntitle: Mine";
    const { dispatches, text } = await insertInto(doc);
    expect(dispatches).toHaveLength(1);
    expect(text).toBe(`${doc}${BODY}`);
  });

  it("treats a closer at EOF as existing frontmatter", async () => {
    const doc = "---\ntitle: Mine\n---";
    const { dispatches, text } = await insertInto(doc);
    expect(dispatches).toHaveLength(1);
    expect(text).toBe(`${doc}${BODY}`);
  });

  it("checks the opener without materializing the document string", async () => {
    const doc = "---\ntitle: Mine\n---\n\nOld body";
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
    });
    let materialized = false;
    const protectedDoc = new Proxy(state.doc, {
      get(target, prop) {
        if (prop === "toString") {
          return () => {
            materialized = true;
            throw new Error("materialized");
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const dispatches: Spec[] = [];
    const view = {
      state: { doc: protectedDoc, selection: state.selection },
      dispatch: vi.fn((spec: Spec) => {
        dispatches.push(spec);
      }),
    };
    (findActiveMarkdownEditor as unknown as Mock).mockReturnValue(view);

    await insertTemplate("daily.md", templates);

    expect(materialized).toBe(false);
    expect(dispatches).toHaveLength(1);
    expect(applyAll(doc, dispatches)).toBe(`${doc}${BODY}`);
  });
});
