import { describe, expect, it, vi, beforeEach } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  mermaidBlockSpec,
  clearMermaidCache,
  defaultMermaidTheme,
  isMermaidVaultTrusted,
  setMermaidVaultTrust,
  mermaidTrustFacet,
  refreshMermaidWidgets,
  MERMAID_VAULT_TRUST_KEY,
} from "../../src/block-widgets/mermaid-widget";
import { registerBlockWidget } from "../../src/block-widgets/registry";
import { renderModeFacet } from "../../src/preview/render-mode";
import { buildPreviewState } from "../../src/preview/collector";
import { testMarkdownFixture } from "../_helpers/test-fixture";
import type { SyntaxNodeRef } from "@lezer/common";
import { makeWidgetEnv } from "../_helpers/widget-env";

// Mock mermaid module so unit tests do not require a real canvas/SVG DOM engine
vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn().mockImplementation(async (_id: string, text: string) => ({
      svg: `<svg data-diagram="${text}"><g></g></svg>`,
    })),
  },
}));

function mockNode(name: string, from: number, to: number): SyntaxNodeRef {
  return {
    from,
    to,
    type: { name } as SyntaxNodeRef["type"],
    node: {} as any,
  } as SyntaxNodeRef;
}

describe("mermaidBlockSpec", () => {
  beforeEach(() => {
    clearMermaidCache();
    vi.clearAllMocks();
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => void store.clear(),
    });
  });

  describe("matches", () => {
    it("matches Mermaid nodes", () => {
      expect(mermaidBlockSpec.matches(mockNode("Mermaid", 0, 20))).toBe(true);
      expect(mermaidBlockSpec.matches(mockNode("FencedCode", 0, 20))).toBe(
        false,
      );
      expect(mermaidBlockSpec.matches(mockNode("Paragraph", 0, 20))).toBe(
        false,
      );
    });
  });

  describe("parse", () => {
    it("parses ```mermaid code blocks into a model", () => {
      const doc = "```mermaid\ngraph TD\n  A-->B\n```\n\nOther text";
      const state = EditorState.create({
        doc,
        selection: { anchor: doc.length - 1 }, // cursor outside block
        extensions: [renderModeFacet.of("live"), defaultMermaidTheme],
      });

      const model = mermaidBlockSpec.parse!(mockNode("Mermaid", 0, 31), makeWidgetEnv(state));
      expect(model).not.toBeNull();
      expect(model?.diagramText).toBe("graph TD\n  A-->B");
      expect(model?.from).toBe(0);
      expect(model?.to).toBe(31);
      expect(model?.inCursor).toBe(false);
    });

    it("ignores non-Mermaid nodes (plain FencedCode, etc.)", () => {
      const doc = "```typescript\nconst x = 1;\n```";
      const state = EditorState.create({
        doc,
        extensions: [renderModeFacet.of("live")],
      });

      const model = mermaidBlockSpec.parse!(
                mockNode("FencedCode", 0, doc.length),
        makeWidgetEnv(state),
      );
      expect(model).toBeNull();
    });

    it("returns null for empty mermaid blocks", () => {
      const doc = "```mermaid\n\n```";
      const state = EditorState.create({
        doc,
        extensions: [renderModeFacet.of("live")],
      });

      const model = mermaidBlockSpec.parse!(
                mockNode("Mermaid", 0, doc.length),
        makeWidgetEnv(state),
      );
      expect(model).toBeNull();
    });

    it("sets inCursor to true when selection is inside the block in live mode", () => {
      const doc = "```mermaid\ngraph TD\n  A-->B\n```";
      const state = EditorState.create({
        doc,
        selection: { anchor: 15 },
        extensions: [renderModeFacet.of("live"), defaultMermaidTheme],
      });

      const model = mermaidBlockSpec.parse!(
                mockNode("Mermaid", 0, doc.length),
        makeWidgetEnv(state),
      );
      expect(model?.inCursor).toBe(true);
    });

    it("keeps inCursor as false in reading mode even when caret is on the block", () => {
      const doc = "```mermaid\ngraph TD\n  A-->B\n```";
      const state = EditorState.create({
        doc,
        selection: { anchor: 15 },
        extensions: [renderModeFacet.of("reading"), defaultMermaidTheme],
      });

      const model = mermaidBlockSpec.parse!(
                mockNode("Mermaid", 0, doc.length),
        makeWidgetEnv(state),
      );
      expect(model?.inCursor).toBe(false);
    });
  });

  describe("span & render", () => {
    it("returns full span when not inCursor and null when inCursor", () => {
      const state = EditorState.create({ doc: "" });
      const modelOut = {
        diagramText: "graph TD\n  A-->B",
        from: 0,
        to: 30,
        inCursor: false,
        theme: "dark",
      };
      const modelIn = { ...modelOut, inCursor: true };

      expect(mermaidBlockSpec.span!(modelOut, state)).toEqual({
        from: 0,
        to: 30,
      });
      expect(mermaidBlockSpec.span!(modelIn, state)).toBeNull();
    });

    it("returns MermaidWidget when not inCursor and null when inCursor", () => {
      const state = EditorState.create({
        doc: "```mermaid\ngraph TD\n  A-->B\n```",
        extensions: [renderModeFacet.of("live")],
      });
      const modelOut = {
        diagramText: "graph TD\n  A-->B",
        from: 0,
        to: 30,
        inCursor: false,
        theme: "dark",
      };
      const modelIn = { ...modelOut, inCursor: true };

      const widget = mermaidBlockSpec.render!(modelOut, state);
      expect(widget).not.toBeNull();
      expect(widget?.constructor.name).toBe("MermaidWidget");

      expect(mermaidBlockSpec.render!(modelIn, state)).toBeNull();
    });
  });

  describe("MermaidWidget DOM and caching", () => {
    it("supports eq() comparison", () => {
      const state = EditorState.create({
        doc: "```mermaid\ngraph TD\n  A-->B\n```",
        extensions: [renderModeFacet.of("live")],
      });
      const model1 = {
        diagramText: "graph TD\n  A-->B",
        from: 0,
        to: 30,
        inCursor: false,
        theme: "dark",
      };
      const model2 = { ...model1 };
      const modelDiff = { ...model1, diagramText: "graph LR\n  A-->B" };

      const w1 = mermaidBlockSpec.render!(model1, state)!;
      const w2 = mermaidBlockSpec.render!(model2, state)!;
      const wDiff = mermaidBlockSpec.render!(modelDiff, state)!;

      expect(w1.eq(w2)).toBe(true);
      expect(w1.eq(wDiff)).toBe(false);
    });

    it("renders SVG immediately on first frame via Pele", () => {
      const state = EditorState.create({
        doc: "```mermaid\ngraph TD\n  A-->B\n```",
        extensions: [renderModeFacet.of("live"), defaultMermaidTheme],
      });
      const model = {
        diagramText: "graph TD\n  A-->B",
        from: 0,
        to: 30,
        inCursor: false,
        theme: "dark",
        isTrusted: true,
      };
      const widget = mermaidBlockSpec.render!(model, state)!;
      const container = widget.toDOM({
        dispatch: vi.fn(),
        requestMeasure: vi.fn(),
        state,
      } as unknown as EditorView);
      expect(container.classList.contains("cm-mermaid-container")).toBe(true);
      // Synchronous Pele render: SVG is present immediately on first frame, no loading placeholder
      expect(container.querySelector(".cm-mermaid-svg svg")).not.toBeNull();
      expect(container.querySelector(".cm-mermaid-loading")).toBeNull();
    });

    it("falls back to async Mermaid when Pele fails on unsupported syntax", async () => {
      const state = EditorState.create({
        doc: "```mermaid\nunknownDiagramType\n  foo\n```",
        extensions: [renderModeFacet.of("live"), defaultMermaidTheme],
      });
      const model = {
        diagramText: "unknownDiagramType\n  foo",
        from: 0,
        to: 35,
        inCursor: false,
        theme: "dark",
        isTrusted: true,
      };
      const widget = mermaidBlockSpec.render!(model, state)!;
      const container = widget.toDOM({
        dispatch: vi.fn(),
        requestMeasure: vi.fn(),
        state,
      } as unknown as EditorView);
      expect(container.classList.contains("cm-mermaid-container")).toBe(true);
      expect(container.querySelector(".cm-mermaid-loading")).not.toBeNull();

      document.body.appendChild(container);
      await vi.waitFor(() => {
        expect(container.querySelector(".cm-mermaid-svg")).not.toBeNull();
      });
      expect(container.querySelector(".cm-mermaid-loading")).toBeNull();
      container.remove();
    });

    it("renders graph TD with subgraphs in vertical top-down layout (Obsidian parity)", () => {
      const state = EditorState.create({
        doc: "```mermaid\ngraph TD\n  subgraph S1\n    A-->B\n  end\n```",
        extensions: [renderModeFacet.of("live"), defaultMermaidTheme],
      });
      const code = `graph TD
    subgraph Linux World
        L1["#!/bin/bash"] --> L2["systemd-run"]
        L2 --> L3["File Descriptors"]
    end
    subgraph z/OS Mainframe World
        M1["//JOB"] --> M2["//EXEC"]
        M2 --> M3["//DD"]
    end`;
      const model = {
        diagramText: code,
        from: 0,
        to: 100,
        inCursor: false,
        theme: "dark",
        isTrusted: true,
      };
      const widget = mermaidBlockSpec.render!(model, state)!;
      const container = widget.toDOM({
        dispatch: vi.fn(),
        requestMeasure: vi.fn(),
        state,
      } as unknown as EditorView);

      const svg = container.querySelector(".cm-mermaid-svg svg");
      expect(svg).not.toBeNull();
      const viewBox = svg?.getAttribute("viewBox");
      expect(viewBox).toBeDefined();
      // Width ~568, Height ~391 (vertical aspect ratio, NOT the flat 1896x188 horizontal strip)
      const parts = viewBox!.split(/\s+/).map(Number);
      const width = parts[2] ?? 0;
      const height = parts[3] ?? 0;
      expect(width).toBeLessThan(800);
      expect(height).toBeGreaterThan(250);
    });

    it("ignoreEvent safely handles text nodes without throwing and allows button clicks", () => {
      const state = EditorState.create({
        doc: "```mermaid\ngraph TD\n  A-->B\n```",
        extensions: [renderModeFacet.of("live"), defaultMermaidTheme],
      });
      const model = {
        diagramText: "graph TD\n  A-->B",
        from: 0,
        to: 30,
        inCursor: false,
        theme: "dark",
        isTrusted: true,
      };
      const widget = mermaidBlockSpec.render!(model, state)!;
      const container = widget.toDOM({
        dispatch: vi.fn(),
        requestMeasure: vi.fn(),
        state,
      } as unknown as EditorView);

      // 1. Text node target (e.g. text inside diagram) — must not throw TypeError
      const textNode = document.createTextNode("A");
      container.appendChild(textNode);
      expect(() => widget.ignoreEvent({ target: textNode } as unknown as Event)).not.toThrow();
      expect(widget.ignoreEvent({ target: textNode } as unknown as Event)).toBe(true);

      // 2. Button target (e.g. code toggle or zoom button) — must return false to allow click
      const btn = container.querySelector("button")!;
      expect(btn).not.toBeNull();
      expect(widget.ignoreEvent({ target: btn } as unknown as Event)).toBe(false);

      // 3. Child inside button (e.g. SVG path or text in button) — must resolve parent button
      const btnChild = btn.firstElementChild ?? btn;
      expect(widget.ignoreEvent({ target: btnChild } as unknown as Event)).toBe(false);
    });

    it("renders .is-guarded banner when vault is untrusted", () => {
      const state = EditorState.create({
        doc: "```mermaid\ngraph TD\n  A-->B\n```",
        extensions: [renderModeFacet.of("live")],
      });
      const model = {
        diagramText: "graph TD\n  A-->B",
        from: 0,
        to: 30,
        inCursor: false,
        theme: "dark",
        isTrusted: false,
      };

      const widget = mermaidBlockSpec.render!(model, state)!;
      const container = widget.toDOM({
        dispatch: vi.fn(),
        requestMeasure: vi.fn(),
        state,
      } as any);

      expect(container.classList.contains("mermaid-wrapper")).toBe(true);
      expect(container.classList.contains("is-guarded")).toBe(true);
      expect(container.querySelector(".mermaid-guard-title")?.textContent).toBe(
        "Display Mermaid diagrams in this vault?",
      );
      expect(container.querySelector(".mermaid-guard-description")?.textContent).toBe(
        "Only allow if you trust the contents of this vault.",
      );
      expect(container.querySelector(".mermaid-guard-btn")?.textContent).toBe(
        "Trust vault",
      );
      expect(container.querySelector(".mermaid-guard-source code")?.textContent).toBe(
        "graph TD\n  A-->B",
      );
      // Must NOT render SVG or show loading placeholder in untrusted mode
      expect(container.querySelector(".cm-mermaid-svg")).toBeNull();
      expect(container.querySelector(".cm-mermaid-loading")).toBeNull();
    });

    it("allows user to trust vault via Trust vault button and re-renders diagram", async () => {
      // Start untrusted
      expect(isMermaidVaultTrusted()).toBe(false);

      const state = EditorState.create({
        doc: "```mermaid\ngraph TD\n  A-->B\n```",
        extensions: [renderModeFacet.of("live")],
      });
      const model = {
        diagramText: "graph TD\n  A-->B",
        from: 0,
        to: 30,
        inCursor: false,
        theme: "dark",
      };

      const widget = mermaidBlockSpec.render!(model, state)!;
      const container = widget.toDOM({
        dispatch: vi.fn(),
        requestMeasure: vi.fn(),
        state,
      } as any);
      document.body.appendChild(container);

      expect(container.classList.contains("is-guarded")).toBe(true);

      // Click "Trust vault" button
      const btn = container.querySelector<HTMLButtonElement>(".mermaid-guard-btn")!;
      btn.click();

      expect(isMermaidVaultTrusted()).toBe(true);
      expect(localStorage.getItem(MERMAID_VAULT_TRUST_KEY)).toBe("true");

      // Await until refresh and async render settle
      await vi.waitFor(() => {
        expect(container.querySelector(".cm-mermaid-svg")).not.toBeNull();
      });
      expect(container.classList.contains("is-guarded")).toBe(false);

      // Revoke trust
      setMermaidVaultTrust(false);
      expect(isMermaidVaultTrusted()).toBe(false);
      expect(container.classList.contains("is-guarded")).toBe(true);

      container.remove();
    });

    it("respects mermaidTrustFacet override", () => {
      const trustedState = EditorState.create({
        doc: "```mermaid\ngraph TD\n  A-->B\n```",
        extensions: [mermaidTrustFacet.of(true)],
      });
      const untrustedState = EditorState.create({
        doc: "```mermaid\ngraph TD\n  A-->B\n```",
        extensions: [mermaidTrustFacet.of(false)],
      });

      const model = {
        diagramText: "graph TD\n  A-->B",
        from: 0,
        to: 30,
        inCursor: false,
        theme: "dark",
      };

      const trustedWidget = mermaidBlockSpec.render!(model, trustedState) as unknown as {
        isTrusted: boolean;
      };
      expect(trustedWidget.isTrusted).toBe(true);

      const untrustedWidget = mermaidBlockSpec.render!(
        model,
        untrustedState,
      ) as unknown as { isTrusted: boolean };
      expect(untrustedWidget.isTrusted).toBe(false);
    });

    it("supports per-vault trust checks", () => {
      localStorage.setItem("vault-123-mermaid-vault-trust", "true");
      expect(isMermaidVaultTrusted("vault-123")).toBe(true);
      expect(isMermaidVaultTrusted("vault-456")).toBe(false);
    });

    it("refreshMermaidWidgets updates mounted widgets", async () => {
      const state = EditorState.create({
        doc: "```mermaid\ngraph TD\n  A-->B\n```",
        extensions: [renderModeFacet.of("live")],
      });
      const model = {
        diagramText: "graph TD\n  A-->B",
        from: 0,
        to: 30,
        inCursor: false,
        theme: "dark",
      };
      const widget = mermaidBlockSpec.render!(model, state)!;
      const container = widget.toDOM({
        dispatch: vi.fn(),
        requestMeasure: vi.fn(),
        state,
      } as any);
      document.body.appendChild(container);

      expect(container.classList.contains("is-guarded")).toBe(true);

      // Manually set trust and call refreshMermaidWidgets directly
      localStorage.setItem(MERMAID_VAULT_TRUST_KEY, "true");
      refreshMermaidWidgets();

      await vi.waitFor(() => {
        expect(container.querySelector(".cm-mermaid-svg")).not.toBeNull();
      });
      expect(container.classList.contains("is-guarded")).toBe(false);
      container.remove();
    });
  });

  describe("integration in live preview", () => {
    it("creates MermaidWidget decoration for ```mermaid in live preview", () => {
      const doc = "```mermaid\ngraph TD\n  A-->B\n```\n\nSome text";
      const fixture = testMarkdownFixture(doc, {
        renderMode: "live",
        extensions: [
          registerBlockWidget(mermaidBlockSpec),
          defaultMermaidTheme,
        ],
        selection: doc.length - 1, // cursor on 'Some text'
      });

      const preview = buildPreviewState(fixture.state, false);
      let foundMermaidWidget = false;
      preview.decorations.between(0, doc.length, (_from, _to, deco) => {
        if (deco.spec.widget?.constructor.name === "MermaidWidget") {
          foundMermaidWidget = true;
        }
      });
      expect(foundMermaidWidget).toBe(true);
    });
  });
});
