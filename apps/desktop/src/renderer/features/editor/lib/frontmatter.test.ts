import { describe, expect, it, vi } from "vitest";
import type { EditorCapabilities } from "@workspace/editor";
import type { FrontmatterModel } from "@workspace/editor/types";

const h = vi.hoisted(() => ({ model: null as FrontmatterModel | null }));

vi.mock("./frontmatter-wasm", () => ({
  parseFrontmatterSync: () => h.model,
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
  for (const line of text.split("\n")) {
    lines.push({ from, to: from + line.length, text: line });
    from += line.length + 1;
  }
  const lineAt = (pos: number) => {
    const index = text.slice(0, pos).split("\n").length - 1;
    return lines[Math.min(index, lines.length - 1)];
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

describe("editFrontmatter", () => {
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
});
