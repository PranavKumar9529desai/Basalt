import { describe, it, expect } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions } from "../../src/editor";
import type { EditorConfig } from "../../src/types";

const dummyConfig: EditorConfig = {
  onFetchLinks: async () => [],
  onFetchTags: async () => [],
  onOpenLink: () => {},
};

describe("Callout live preview integration", () => {
  it("renders callout with inner math as unified block widget when cursor is outside", () => {
    const doc = `### Section 4.2

> [!NOTE]
> ### Special Relativity Energy Formula
> In special relativity, the total energy of a particle with relativistic momentum $p$ and rest mass $m_0$ is given by:
>
> $$E = \\sqrt{(pc)^2 + (m_0 c^2)^2}$$
>
> When the particle is at rest ($p = 0$), this reduces to the famous formula $E = m_0 c^2$.
`;

    const state = EditorState.create({
      doc,
      selection: { anchor: 0 }, // Cursor at top (outside callout)
      extensions: createEditorExtensions(dummyConfig),
    });

    const view = new EditorView({ state });

    // Find all rendered callouts in the DOM
    const calloutEl = view.dom.querySelector(".callout.callout-note");
    expect(calloutEl).not.toBeNull();

    // Verify title
    const title = calloutEl?.querySelector(".callout-title-inner");
    expect(title?.textContent).toBe("Note");

    // Verify heading inside callout content
    const h3 = calloutEl?.querySelector(".callout-content h3");
    expect(h3).not.toBeNull();
    expect(h3?.textContent).toContain("Special Relativity Energy Formula");

    // Verify math block inside callout content
    const mathBlock = calloutEl?.querySelector(
      ".callout-content .cm-math-block, .callout-content .math-block",
    );
    expect(mathBlock).not.toBeNull();

    view.destroy();
  });
});
