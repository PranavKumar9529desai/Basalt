import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorCapabilities } from "@workspace/editor";
import type { FrontmatterModel } from "@workspace/editor/types";

const h = vi.hoisted(() => ({
  model: null as FrontmatterModel | null,
  parsed: [] as string[],
}));

vi.mock("./frontmatter-wasm", () => ({
  parseFrontmatterSync: (text: string) => {
    h.parsed.push(text);
    return h.model;
  },
  initFrontmatterWasm: async () => {},
}));

import { editFrontmatter } from "./frontmatter";

interface Edit {
  from: number;
  to?: number;
  insert?: string;
}

/** Minimal `EditorCapabilities` surface used by `editFrontmatter`. */
function capabilitiesFor(text: string, edits: Edit[]): EditorCapabilities {
  const lines: { from: number; to: number; text: string }[] = [];
  let from = 0;
  for (;;) {
    const nl = text.indexOf("\n", from);
    const end = nl < 0 ? text.length : nl;
    const to = end > from && text.charCodeAt(end - 1) === 13 ? end - 1 : end;
    lines.push({ from, to, text: text.slice(from, to) });
    if (nl < 0) break;
    from = nl + 1;
  }
  const lineAt = (pos: number) => {
    const found = lines.findIndex((line) => pos <= line.to);
    return lines[found < 0 ? lines.length - 1 : found];
  };
  return {
    length: text.length,
    lineAt,
    sliceString: (start: number, end: number) => text.slice(start, end),
    dispatch: ({ changes }: { changes: Edit }) => {
      edits.push(changes);
    },
  } as unknown as EditorCapabilities;
}

function apply(text: string, edit: Edit): string {
  const from = edit.from;
  const to = edit.to ?? from;
  return text.slice(0, from) + (edit.insert ?? "") + text.slice(to);
}

function modelWith(
  keySpan: { start: number; end: number },
  valueSpan: { start: number; end: number },
  blockEnd: number,
): FrontmatterModel {
  return {
    entries: [
      {
        key: "a",
        value: { type: "text", value: "b" },
        keySpan,
        valueSpan,
      },
    ],
    diagnostics: [],
    blockSpan: { start: 0, end: blockEnd },
  };
}

describe("editFrontmatter", () => {
  beforeEach(() => {
    h.parsed.length = 0;
  });

  it("writes a valid mapping for an empty property template", () => {
    const text = "---\ntags:\n---\n";
    h.model = {
      entries: [
        {
          key: "tags",
          value: { type: "null" },
          keySpan: { start: 4, end: 8 },
          valueSpan: { start: 9, end: 9 },
        },
      ],
      diagnostics: [],
      blockSpan: { start: 0, end: 10 },
    };
    const edits: Edit[] = [];

    editFrontmatter(capabilitiesFor(text, edits), "tags", {
      type: "list",
      items: [
        { type: "text", value: "mainframe" },
        { type: "text", value: "mainframe/vsam" },
      ],
    });

    expect(edits).toHaveLength(1);
    expect(apply(text, edits[0])).toBe(
      '---\ntags: ["mainframe", "mainframe/vsam"]\n---\n',
    );
  });

  it("renames and rewrites a block list in one change", () => {
    const text = "---\naliases:\n  - a\n  - b\n---\n";
    h.model = {
      entries: [
        {
          key: "aliases",
          value: { type: "list", items: [] },
          keySpan: { start: 4, end: 11 },
          valueSpan: { start: 12, end: 23 },
        },
      ],
      diagnostics: [],
      blockSpan: { start: 0, end: 24 },
    };
    const edits: Edit[] = [];

    editFrontmatter(
      capabilitiesFor(text, edits),
      "aliases",
      { type: "list", items: [{ type: "text", value: "z-arch" }] },
      "tags",
    );

    expect(edits).toHaveLength(1);
    expect(apply(text, edits[0])).toBe('---\ntags: ["z-arch"]\n---\n');
  });

  it("reads only the strict LF block and edits its entry byte-for-byte", () => {
    const text = "---\na: b\n---\nBODY\n";
    h.model = modelWith({ start: 4, end: 5 }, { start: 7, end: 8 }, 9);
    const edits: Edit[] = [];

    editFrontmatter(capabilitiesFor(text, edits), "a", {
      type: "text",
      value: "c",
    });

    expect(h.parsed).toEqual(["---\na: b\n---\n"]);
    expect(edits).toHaveLength(1);
    expect(apply(text, edits[0])).toBe('---\na: "c"\n---\nBODY\n');
  });

  it("keeps CRLF bytes when updating an existing block", () => {
    const text = "---\r\na: b\r\n---\r\nBODY\r\n";
    h.model = modelWith({ start: 5, end: 6 }, { start: 8, end: 9 }, 11);
    const edits: Edit[] = [];

    editFrontmatter(capabilitiesFor(text, edits), "a", {
      type: "text",
      value: "c",
    });

    expect(h.parsed).toEqual(["---\r\na: b\r\n---\r\n"]);
    expect(edits).toHaveLength(1);
    expect(apply(text, edits[0])).toBe('---\r\na: "c"\r\n---\r\nBODY\r\n');
  });

  it("keeps the BOM and reads the block after it", () => {
    const text = "\uFEFF---\na: b\n---\nBODY\n";
    h.model = modelWith({ start: 5, end: 6 }, { start: 8, end: 8 }, 10);
    const edits: Edit[] = [];

    editFrontmatter(capabilitiesFor(text, edits), "a", {
      type: "text",
      value: "c",
    });

    expect(h.parsed).toEqual(["\uFEFF---\na: b\n---\n"]);
    expect(edits).toHaveLength(1);
    expect(apply(text, edits[0])).toBe('\uFEFF---\na: "c"\n---\nBODY\n');
  });

  it("keeps BOM and CRLF bytes together", () => {
    const text = "\uFEFF---\r\na: b\r\n---\r\nBODY\r\n";
    h.model = modelWith({ start: 6, end: 7 }, { start: 9, end: 10 }, 12);
    const edits: Edit[] = [];

    editFrontmatter(capabilitiesFor(text, edits), "a", {
      type: "text",
      value: "c",
    });

    expect(h.parsed).toEqual(["\uFEFF---\r\na: b\r\n---\r\n"]);
    expect(edits).toHaveLength(1);
    expect(apply(text, edits[0])).toBe('\uFEFF---\r\na: "c"\r\n---\r\nBODY\r\n');
  });

  it("reads a dot-closer block through the closer newline", () => {
    const text = "---\na: b\n...\nBODY\n";
    h.model = modelWith({ start: 4, end: 5 }, { start: 7, end: 8 }, 9);
    const edits: Edit[] = [];

    editFrontmatter(capabilitiesFor(text, edits), "a", {
      type: "text",
      value: "c",
    });

    expect(h.parsed).toEqual(["---\na: b\n...\n"]);
    expect(edits).toHaveLength(1);
    expect(apply(text, edits[0])).toBe('---\na: "c"\n...\nBODY\n');
  });

  it("inserts before the strict closer, not a stale model span", () => {
    const text = "---\na: b\n---\nBODY\n";
    h.model = {
      entries: [],
      diagnostics: [],
      blockSpan: { start: 0, end: 999 },
    };
    const edits: Edit[] = [];

    editFrontmatter(capabilitiesFor(text, edits), "rating", {
      type: "number",
      value: 3,
    });

    expect(edits).toEqual([{ from: 9, insert: "rating: 3\n" }]);
    expect(apply(text, edits[0])).toBe("---\na: b\nrating: 3\n---\nBODY\n");
  });

  it("inserts a CRLF line into a CRLF block", () => {
    const text = "---\r\na: b\r\n---\r\nBODY\r\n";
    h.model = {
      entries: [],
      diagnostics: [],
      blockSpan: { start: 0, end: 11 },
    };
    const edits: Edit[] = [];

    editFrontmatter(capabilitiesFor(text, edits), "rating", {
      type: "number",
      value: 3,
    });

    expect(edits).toEqual([{ from: 11, insert: "rating: 3\r\n" }]);
    expect(apply(text, edits[0])).toBe("---\r\na: b\r\nrating: 3\r\n---\r\nBODY\r\n");
  });

  it("does not create a block when a BOM note has no frontmatter", () => {
    const text = "\uFEFF# Note\r\n";
    h.model = { entries: [], diagnostics: [], blockSpan: null };
    const edits: Edit[] = [];

    editFrontmatter(capabilitiesFor(text, edits), "a", {
      type: "text",
      value: "b",
    });

    expect(edits).toEqual([]);
    expect(h.parsed).toEqual([]);
  });

  const rejected = [
    ["padded opener", "--- \na: b\n---\nBODY\n"],
    ["padded closer", "---\na: b\n--- \nBODY\n"],
    ["leading whitespace", " ---\na: b\n---\nBODY\n"],
    ["four dashes", "----\na: b\n----\nBODY\n"],
    ["unclosed block", "---\na: b\nBODY\n"],
    ["closer at EOF", "---\na: b\n---"],
  ] as const;

  for (const [name, text] of rejected) {
    it(`never edits or parses a non-strict block: ${name}`, () => {
      h.model = modelWith({ start: 4, end: 5 }, { start: 7, end: 8 }, 9);
      const edits: Edit[] = [];

      editFrontmatter(capabilitiesFor(text, edits), "a", {
        type: "text",
        value: "c",
      });

      expect(edits).toEqual([]);
      expect(h.parsed).toEqual([]);
    });
  }
});
