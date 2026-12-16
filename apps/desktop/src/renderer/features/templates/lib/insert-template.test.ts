import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import { EditorState } from "@codemirror/state";
import { findActiveMarkdownEditor } from "@workspace/editor";
import { installViewServices, type ViewServices } from "@workspace/views";
import { insertTemplate } from "./commands";

const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => "");
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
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

async function insertInto(raw: string) {
  const doc = raw.replace(/\r\n/g, "\n");
  const { view, dispatches } = viewFor(doc);
  (findActiveMarkdownEditor as unknown as Mock).mockReturnValue(view);
  await insertTemplate("daily.md");
  return { dispatches, text: applyAll(doc, dispatches) };
}

describe("insertTemplate strict frontmatter detection", () => {
  beforeEach(() => {
    installViewServices({
      endpoints: { queries: mockQueries() },
    } as unknown as ViewServices);
    hostCall.mockReset();
    (findActiveMarkdownEditor as unknown as Mock).mockReset();
    hostCall.mockResolvedValue(TEMPLATE);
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
});
