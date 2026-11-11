import { describe, it, expect } from "vitest";
import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { CALLOUT_RE, calloutBlockSpec } from "../../src/block-widgets/callout-widget";
import { defineBlockWidget } from "../../src/block-widgets/registry";
import { renderCalloutBodyMarkdown } from "../../src/block-widgets/callout-render";
import { buildPreviewState } from "../../src/preview/collector";
import { testMarkdownFixture } from "../_helpers/test-fixture";

/** Mount the callout widget the kernel builds for `doc`, or null. */
function mountCallout(state: EditorState): HTMLElement | null {
  const preview = buildPreviewState(state, false);
  const view = new EditorView({ state });
  let found: HTMLElement | null = null;
  preview.decorations.between(0, state.doc.length, (_from, _to, deco) => {
    const widget = (
      deco.spec as {
        widget?: {
          descriptor?: { specId?: string };
          toDOM?: (view: EditorView) => HTMLElement;
        };
      }
    ).widget;
    if (widget?.descriptor?.specId === "callout" && widget.toDOM) {
      found = widget.toDOM(view);
    }
  });
  view.destroy();
  return found;
}

function readingState(doc: string): EditorState {
  return testMarkdownFixture(doc, {
    renderMode: "reading",
    selection: doc.length,
    extensions: [defineBlockWidget(calloutBlockSpec)],
  }).state;
}

const CALL_OUT =
  "> [!NOTE] Special Relativity\n> ### Energy Formula\n> In relativity, $E = mc^2$.\n>\n> $$E = \\sqrt{(pc)^2 + (m_0 c^2)^2}$$";

describe("callout block spec", () => {
  it("matches callout regex", () => {
    expect(CALLOUT_RE.test("> [!NOTE]")).toBe(true);
    expect(CALLOUT_RE.test("> [!tip] Complex Exponential Form")).toBe(true);
    expect(CALLOUT_RE.test("> [!warning]- Collapsed warning")).toBe(true);
    expect(CALLOUT_RE.test("> plain quote")).toBe(false);
  });

  it("claims only blockquote nodes whose first line is a callout header", () => {
    const probe = (node: string, info: string) => ({
      node,
      info,
      bodyLength: 0,
      raw: false,
    });
    expect(calloutBlockSpec.claim(probe("Blockquote", "> [!NOTE] Title"))).toBe(
      true,
    );
    expect(calloutBlockSpec.claim(probe("Blockquote", "> plain quote"))).toBe(
      false,
    );
    expect(calloutBlockSpec.claim(probe("Paragraph", "> [!NOTE]"))).toBe(false);
  });

  it("declares a non-unknown height and keeps the editor owning events", () => {
    const source = {
      text: CALL_OUT,
      body: "",
      info: "> [!NOTE] Special Relativity",
      from: 0,
      to: CALL_OUT.length,
      mode: "live" as const,
      raw: false,
    };
    expect(calloutBlockSpec.height(source)).toBeGreaterThan(0);
    expect(calloutBlockSpec.events).toBe("editor");
  });

  it("renders the callout with title and rendered body", () => {
    const el = mountCallout(readingState(CALL_OUT))!;
    expect(el).not.toBeNull();
    expect(el.classList.contains("callout")).toBe(true);
    expect(el.classList.contains("callout-note")).toBe(true);
    expect(el.getAttribute("data-callout")).toBe("note");

    expect(el.querySelector(".callout-title-inner")?.textContent).toBe(
      "Special Relativity",
    );
    const contentEl = el.querySelector(".callout-content");
    expect(contentEl).not.toBeNull();
    expect(contentEl?.querySelector("h3")?.textContent).toContain(
      "Energy Formula",
    );
    expect(contentEl?.querySelector(".cm-math-block, .math-block")).not.toBeNull();
  });

  it("renders a collapsible callout that toggles on fold click", () => {
    const doc = "> [!tip]- Collapsible Tip\n> Hidden until expanded";
    const el = mountCallout(readingState(doc))!;
    expect(el.classList.contains("is-collapsed")).toBe(true);

    const foldBtn = el.querySelector(".callout-fold");
    expect(foldBtn).not.toBeNull();
    foldBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(el.classList.contains("is-collapsed")).toBe(false);
  });

  it("claims and renders a single-line callout with no trailing newline", () => {
    const doc = "> [!note]";
    const el = mountCallout(readingState(doc))!;
    expect(el).not.toBeNull();
    expect(el.classList.contains("callout-note")).toBe(true);
    expect(el.querySelector(".callout-title-inner")?.textContent).toBe("Note");
  });

  it("renderCalloutBodyMarkdown handles lists and checkboxes", () => {
    const md = "- [x] Done\n- [ ] Todo\n- Regular item";
    const el = renderCalloutBodyMarkdown(md);
    const items = el.querySelectorAll("li");
    expect(items.length).toBe(3);

    const checkboxes = el.querySelectorAll("input[type='checkbox']");
    expect(checkboxes.length).toBe(2);
    expect((checkboxes[0] as HTMLInputElement).checked).toBe(true);
    expect((checkboxes[1] as HTMLInputElement).checked).toBe(false);
  });
});
