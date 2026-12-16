/**
 * Regression test: frontmatter widget rendering through the full live-preview
 * pipeline (kernel walk → decoration set → mount).
 *
 * Verifies the frontmatter block widget dispatches in both live and reading
 * modes when a parser is provided, and that no widget is produced without a
 * parser (the dim line fallback owns the block).
 */
import { describe, expect, it } from "vitest";
import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { buildPreviewState } from "../../src/preview/collector";
import { frontmatterBlockWidgetGroup } from "../../src/block-widgets/frontmatter-block";
import type { FrontmatterModel, ParseFrontmatterFn } from "../../src/types";
import { testMarkdownFixture } from "../_helpers";

/**
 * Stub parser that mirrors the real WASM parser's `fm_bounds` contract
 * (crates/basalt-parser/src/frontmatter.rs): the closing `---` must be
 * followed by a newline, else the block is undetectable and the parser
 * returns null.
 */
const stubParser: ParseFrontmatterFn = (
  text: string,
): FrontmatterModel | null => {
  if (!text.startsWith("---\n")) return null;
  const lines = text.split("\n");
  const closeIdx = lines.findIndex(
    (l, i) => i > 0 && (l.trim() === "---" || l.trim() === "..."),
  );
  if (closeIdx < 0) return null;
  if (!text.endsWith("\n")) return null;

  const entries = [];
  for (let i = 1; i < closeIdx; i++) {
    const line = lines[i];
    const m = line.match(/^([a-zA-Z_][\w-]*)(\s*):(.*)$/);
    if (m) {
      const lineStart = lines.slice(0, i).join("\n").length + 1;
      entries.push({
        key: m[1],
        value: { type: "text" as const, value: m[3].trim() },
        keySpan: { start: lineStart, end: lineStart + m[1].length },
        valueSpan: {
          start: lineStart + m[1].length + 1,
          end: lineStart + line.length,
        },
      });
    }
  }
  return {
    entries,
    diagnostics: [],
    blockSpan: { start: 0, end: text.length },
  };
};

function makeFixture(
  doc: string,
  opts: {
    renderMode?: "live" | "reading";
    parser?: ParseFrontmatterFn | null;
  } = {},
) {
  const groupConfig: { parseFrontmatter?: ParseFrontmatterFn } =
    opts.parser === null ? {} : { parseFrontmatter: opts.parser ?? stubParser };
  // EditorState normalizes CRLF to LF, so the cursor uses the normalized
  // length; the raw length is rejected as outside the document.
  const normalized = doc.replace(/\r\n/g, "\n");
  return testMarkdownFixture(normalized, {
    renderMode: opts.renderMode,
    selection: normalized.length,
    extensions: [frontmatterBlockWidgetGroup(groupConfig)],
  });
}

function frontmatterWidget(state: EditorState):
  | {
      descriptor: { specId: string };
      toDOM: (view: EditorView) => HTMLElement;
    }
  | null {
  const preview = buildPreviewState(state, false);
  let widget:
    | { descriptor: { specId: string }; toDOM: (view: EditorView) => HTMLElement }
    | null = null;
  preview.decorations.between(0, state.doc.length, (_from, _to, deco) => {
    const candidate = (
      deco.spec as {
        widget?: {
          descriptor?: { specId?: string };
          toDOM?: (view: EditorView) => HTMLElement;
        };
      }
    ).widget;
    if (candidate?.descriptor?.specId === "frontmatter" && candidate.toDOM) {
      widget = candidate as {
        descriptor: { specId: string };
        toDOM: (view: EditorView) => HTMLElement;
      };
    }
  });
  return widget;
}

const DOC = "---\ntitle: Hello\n---\n\nBody text";

describe("frontmatter widget — live-preview pipeline", () => {
  it("mounts the properties panel in live mode (parser provided)", () => {
    const { state } = makeFixture(DOC, { renderMode: "live" });
    const widget = frontmatterWidget(state);
    expect(widget).not.toBeNull();
    const view = new EditorView({ state });
    try {
      const el = widget!.toDOM(view);
      // The kernel owns the measured frame; the panel is its content child.
      expect(el.querySelector(".cm-frontmatter-properties")).not.toBeNull();
      expect(
        (el.querySelector(".cm-fm-key") as HTMLInputElement | null)?.value,
      ).toBe("title");
    } finally {
      view.destroy();
    }
  });

  it("mounts in reading mode too (parser provided)", () => {
    const { state } = makeFixture(DOC, { renderMode: "reading" });
    expect(frontmatterWidget(state)).not.toBeNull();
  });

  it("declines an unclosed frontmatter fence so the draft stays editable", () => {
    const { state, report } = makeFixture("---\ntitle: x", {
      renderMode: "live",
    });
    expect(frontmatterWidget(state)).toBeNull();
    expect(report.replaces.some((r) => r.widget === "BlockWidget")).toBe(false);
  });

  it("produces no widget when no parser is provided (dim fallback path)", () => {
    const fixture = makeFixture(DOC, { parser: null });
    expect(frontmatterWidget(fixture.state)).toBeNull();
  });

  it("produces a replace decoration covering the frontmatter block (live)", () => {
    const { report } = makeFixture(DOC, { renderMode: "live" });
    const replace = report.replaces.find(
      (r) => r.from === 0 && r.widget === "BlockWidget",
    );
    expect(replace).toBeDefined();
    expect(replace!.to).toBeGreaterThan(0);
  });

  it("mounts on a CRLF note without changing the document bytes", () => {
    const doc = "---\r\ntitle: Hello\r\n---\r\n\r\nBody text\r\n";
    const { state, report } = makeFixture(doc, { renderMode: "live" });
    expect(frontmatterWidget(state)).not.toBeNull();
    expect(report.replaces.some((r) => r.from === 0 && r.to === 20)).toBe(true);
    expect(state.doc.toString()).toBe(doc.replace(/\r\n/g, "\n"));
  });

  it("mounts on a dot-closer block and stops at the closer", () => {
    const doc = "---\ntitle: Hello\n...\n\nBody text";
    const { state, report } = makeFixture(doc, { renderMode: "live" });
    expect(frontmatterWidget(state)).not.toBeNull();
    expect(report.replaces.some((r) => r.from === 0 && r.to === 20)).toBe(true);
  });

  it("declines padded and four-dash fences even when Lezer claims a node", () => {
    for (const doc of [
      "--- \ntitle: Hello\n---\nbody\n",
      "---\ntitle: Hello\n----\nbody\n",
      " ---\ntitle: Hello\n---\nbody\n",
    ]) {
      const { state, report } = makeFixture(doc, { renderMode: "live" });
      expect(frontmatterWidget(state)).toBeNull();
      expect(report.replaces.every((r) => r.widget !== "BlockWidget")).toBe(true);
    }
  });
});
