/**
 * Standalone reading surfaces forward the mermaid vault-trust fields
 * into the block-widget host, matching edit mode (editor-groups). The
 * reading composition previously dropped them, so a standalone reading
 * surface rendered the trust guard even for a trusted vault.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { readingExtensions } from "../../src/editor";
import { clearMermaidCache } from "../../src/block-widgets/mermaid-widget";
import { ensureCompleteParse, forceCompleteParse } from "../_helpers/force-complete-parse";

const DOC = "```mermaid\ngraph TD\n  A-->B\n```\n\nBelow text";

const mounted: EditorView[] = [];

function mountReadingSurface(config: Parameters<typeof readingExtensions>[0]) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const state = EditorState.create({
    doc: DOC,
    selection: { anchor: DOC.length },
    extensions: [readingExtensions(config)],
  });
  ensureCompleteParse(state);
  const view = new EditorView({ state, parent });
  forceCompleteParse(view);
  mounted.push(view);
  return view;
}

describe("reading-surface mermaid trust forwarding", () => {
  beforeEach(() => {
    clearMermaidCache();
    vi.clearAllMocks();
    document.documentElement.dataset.themeMode = "dark";
  });

  afterEach(() => {
    for (const view of mounted.splice(0)) {
      const parent = view.dom.parentElement;
      view.destroy();
      parent?.remove();
    }
  });

  it("renders the diagram (not the trust guard) when the vault is trusted", async () => {
    const view = mountReadingSurface({
      isMermaidTrusted: () => true,
      trustMermaidVault: () => {},
    });

    await vi.waitFor(
      () => {
        expect(view.dom.querySelector(".cm-mermaid-svg svg")).not.toBeNull();
      },
      { timeout: 10_000 },
    );
    expect(view.dom.querySelector(".cm-mermaid-error")).toBeNull();
    expect(view.dom.querySelector(".mermaid-guard-title")).toBeNull();
    expect(view.dom.querySelector(".is-guarded")).toBeNull();
  });

  it("still shows the trust guard for an explicitly untrusted vault and forwards the trust action", async () => {
    let trusted = false;
    const trustMermaidVault = vi.fn(() => {
      trusted = true;
    });
    const view = mountReadingSurface({
      isMermaidTrusted: () => trusted,
      trustMermaidVault,
    });

    await vi.waitFor(
      () => {
        expect(view.dom.querySelector(".mermaid-guard-title")?.textContent).toBe(
          "Display Mermaid diagrams in this vault?",
        );
      },
      { timeout: 10_000 },
    );
    expect(view.dom.querySelector(".cm-mermaid-svg svg")).toBeNull();
    expect(view.dom.querySelector(".cm-mermaid-error")).toBeNull();

    view.dom.querySelector<HTMLButtonElement>(".mermaid-guard-btn")!.click();
    expect(trustMermaidVault).toHaveBeenCalledTimes(1);
    expect(trusted).toBe(true);
  });

  it("shows the trust guard when no trust config is supplied", async () => {
    const view = mountReadingSurface({});

    await vi.waitFor(
      () => {
        expect(view.dom.querySelector(".mermaid-guard-title")?.textContent).toBe(
          "Display Mermaid diagrams in this vault?",
        );
      },
      { timeout: 10_000 },
    );
    expect(view.dom.querySelector(".cm-mermaid-svg svg")).toBeNull();
    expect(view.dom.querySelector(".cm-mermaid-error")).toBeNull();
  });
});
