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
  return testMarkdownFixture(doc, {
    renderMode: opts.renderMode,
    selection: doc.length,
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
      expect(el.classList.contains("cm-frontmatter-properties")).toBe(true);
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
});
