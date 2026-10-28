import { describe, it, expect } from "vitest";
import type { EditorView } from "@codemirror/view";
import type { EditorState } from "@codemirror/state";
import {
  CALLOUT_RE,
  CalloutBlockWidget,
  calloutBlockSpec,
  type CalloutModel,
} from "../../src/block-widgets/callout-widget";
import { renderCalloutBodyMarkdown } from "../../src/block-widgets/callout-render";

describe("CalloutBlockWidget and Spec", () => {
  it("matches callout regex", () => {
    expect(CALLOUT_RE.test("> [!NOTE]")).toBe(true);
    expect(CALLOUT_RE.test("> [!tip] Complex Exponential Form")).toBe(true);
    expect(CALLOUT_RE.test("> [!warning]- Collapsed warning")).toBe(true);
    expect(CALLOUT_RE.test("> plain quote")).toBe(false);
  });

  it("renders CalloutBlockWidget with title and rendered body", () => {
    const model: CalloutModel = {
      type: "note",
      title: "Special Relativity",
      fold: "",
      bodyText: "### Energy Formula\nIn relativity, $E = mc^2$.\n\n$$E = \\sqrt{(pc)^2 + (m_0 c^2)^2}$$",
      raw: "> [!NOTE] Special Relativity\n> ### Energy Formula\n> In relativity, $E = mc^2$.\n>\n> $$E = \\sqrt{(pc)^2 + (m_0 c^2)^2}$$",
      active: false,
      from: 0,
      to: 100,
    };

    const widget = new CalloutBlockWidget(model);
    const dummyView = {
      dispatch: () => {},
      focus: () => {},
    } as unknown as EditorView;

    const el = widget.toDOM(dummyView);
    expect(el.classList.contains("callout")).toBe(true);
    expect(el.classList.contains("callout-note")).toBe(true);
    expect(el.getAttribute("data-callout")).toBe("note");

    const titleEl = el.querySelector(".callout-title-inner");
    expect(titleEl?.textContent).toBe("Special Relativity");

    const contentEl = el.querySelector(".callout-content");
    expect(contentEl).not.toBeNull();

    // Check heading rendering
    const h3 = contentEl?.querySelector("h3");
    expect(h3).not.toBeNull();
    expect(h3?.textContent).toContain("Energy Formula");

    // Check display math rendering
    const mathBlock = contentEl?.querySelector(".cm-math-block, .math-block");
    expect(mathBlock).not.toBeNull();
  });

  it("renders collapsible callout with toggle functionality", () => {
    const model: CalloutModel = {
      type: "tip",
      title: "Collapsible Tip",
      fold: "-",
      bodyText: "Hidden until expanded",
      raw: "> [!tip]- Collapsible Tip\n> Hidden until expanded",
      active: false,
      from: 0,
      to: 50,
    };

    const widget = new CalloutBlockWidget(model);
    const dummyView = {
      dispatch: () => {},
      focus: () => {},
    } as unknown as EditorView;

    const el = widget.toDOM(dummyView);
    expect(el.classList.contains("is-collapsed")).toBe(true);

    const foldBtn = el.querySelector(".callout-fold");
    expect(foldBtn).not.toBeNull();

    // Simulate click on fold button
    foldBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(el.classList.contains("is-collapsed")).toBe(false);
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

  it("spec returns null when active (cursor inside block)", () => {
    const activeModel: CalloutModel = {
      type: "note",
      title: "Note",
      fold: "",
      bodyText: "Body",
      raw: "> [!note]\n> Body",
      active: true,
      from: 0,
      to: 20,
    };

    const rendered = calloutBlockSpec.render?.(
      activeModel,
      {} as unknown as EditorState,
    );
    expect(rendered).toBeNull();
  });
});
