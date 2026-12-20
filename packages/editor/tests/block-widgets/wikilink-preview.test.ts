import { afterEach, describe, expect, it } from "vitest";
import {
  blockHostFacet,
  blockWidgetKernel,
  blockWidgetSpecsFacet,
} from "../../src/block-widgets/registry";
import { wikilinkPreviewSpec } from "../../src/block-widgets/wikilink-preview-widget";
import { testMarkdownFixture } from "../_helpers";
import { blockUi } from "../_helpers/block-widget";
import {
  buildKeymapEditor,
  destroyKeymapEditor,
  focusPreview,
} from "../_helpers/keymap-harness";

afterEach(destroyKeymapEditor);

const extensions = [
  blockWidgetSpecsFacet.of(wikilinkPreviewSpec),
  blockHostFacet.of({
    linkTargetKind: (target) =>
      target === "docs/" || target === "docs" ? "folder" : "note",
  }),
  blockWidgetKernel,
];

function previewPoints(
  report: ReturnType<typeof testMarkdownFixture>["report"],
) {
  return report.replaces.filter(
    (entry) => entry.from === entry.to && entry.widget === "BlockWidget",
  );
}

describe("wikilink beside-source preview", () => {
  it("mounts the rendered link below the line while the caret reveals raw source", () => {
    const doc = "see [[Note|Alias]] tail";
    const { report } = testMarkdownFixture(doc, {
      selection: 8,
      extensions,
    });
    expect(report.replaces.some((entry) => entry.from < entry.to)).toBe(false);
    const points = previewPoints(report);
    expect(points).toHaveLength(1);
    expect(points[0].from).toBe(doc.length);
  });

  it("does not mount the preview when the caret is outside the link", () => {
    const doc = "see [[Note]] tail";
    const { report } = testMarkdownFixture(doc, { selection: 0, extensions });
    expect(previewPoints(report)).toHaveLength(0);
  });

  it("does not mount the preview in an unfocused pane or reading mode", () => {
    const doc = "see [[Note]] tail";
    expect(
      previewPoints(
        testMarkdownFixture(doc, {
          selection: 8,
          focused: false,
          extensions,
        }).report,
      ),
    ).toHaveLength(0);
    expect(
      previewPoints(
        testMarkdownFixture(doc, {
          selection: 8,
          renderMode: "reading",
          extensions,
        }).report,
      ),
    ).toHaveLength(0);
  });

  it("mounts the rendered link in the live editor while editing the source", () => {
    const { view } = buildKeymapEditor("see [[Note|Alias]] tail", 8);
    focusPreview(view);
    const preview = view.dom.querySelector(".cm-beside-source-wikilink");
    expect(preview).not.toBeNull();
    expect(preview?.textContent).toBe("Alias");
    expect(preview?.getAttribute("aria-hidden")).toBe("true");
    expect(view.state.doc.toString()).toBe("see [[Note|Alias]] tail");
    view.destroy();
  });

  it("renders the same link presentation and keeps the preview aria-hidden", () => {
    const source = {
      text: "[[docs/]]",
      content: "[[docs/]]",
      prefix: "",
      body: "[[docs/]]",
      info: "docs/",
      from: 4,
      to: 12,
      mode: "live" as const,
      raw: false,
      revealed: true,
      write: (content: string) => content,
    };
    const host = {
      linkTargetKind: () => "folder" as const,
    };
    const { ui } = blockUi<null>({ status: "idle" }, host);
    const mounted = wikilinkPreviewSpec.mount(source, ui);
    expect(mounted.el.getAttribute("aria-hidden")).toBe("true");
    expect(mounted.el.className).toContain("cm-live-wikilink");
    expect(mounted.el.className).toContain("cm-live-wikilink-folder");
    expect(mounted.el.textContent).toBe("docs/");
    expect(mounted.el.dataset.linkTarget).toBe("docs/");
    expect(mounted.el.dataset.linkType).toBe("folder");
  });
});
