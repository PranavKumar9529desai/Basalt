import { describe, expect, it, vi, beforeEach } from "vitest";
import { EditorState } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  MERMAID_APPEARANCE_EVENT,
  mermaidBlockSpec,
} from "../../src/block-widgets/mermaid-widget";
import { clearMermaidCache } from "../../src/pure/mermaid-cache";
import {
  blockHostFacet,
  blockWidgetSpecsFacet,
} from "../../src/block-widgets/registry";
import type { BlockHost, BlockSource, DataState } from "../../src/block-widgets/registry";
import { blockSource, blockUi } from "../_helpers/block-widget";
import { buildPreviewState } from "../../src/preview/collector";
import { livePreviewPlugin } from "../../src/preview/live-preview";
import { basaltMarkdownExtensions } from "../_helpers";

const makeSource = (body = "graph TD\n  A-->B", over = {}) =>
  blockSource("mermaid", body, over);
const makeUi = (
  state: DataState<void> = { status: "ready", value: undefined },
  host: BlockHost = {},
) => blockUi(state, host);

function mount(over: Partial<BlockSource> = {}, host: BlockHost = {}) {
  const args = makeUi(undefined, host);
  const mounted = mermaidBlockSpec.mount(makeSource(undefined, over), args.ui);
  document.body.appendChild(mounted.el);
  return { ...args, mounted };
}

const trustedHost: BlockHost = { isMermaidTrusted: () => true };

describe("mermaidBlockSpec", () => {
  beforeEach(() => {
    clearMermaidCache();
    vi.clearAllMocks();
    document.documentElement.dataset.themeMode = "dark";
  });

  it("claims mermaid fences with a body", () => {
    const claim = mermaidBlockSpec.claim;
    expect(
      claim({ node: "Mermaid", info: "", bodyLength: 5, raw: false }),
    ).toBe(true);
    expect(
      claim({ node: "FencedCode", info: "mermaid", bodyLength: 5, raw: false }),
    ).toBe(false);
    expect(
      claim({ node: "DqlQuery", info: "", bodyLength: 5, raw: false }),
    ).toBe(false);
    expect(
      claim({ node: "Mermaid", info: "", bodyLength: 0, raw: false }),
    ).toBe(false);
  });

  it("has no data source but an identity that tracks theme, trust and cache version", () => {
    const trusted = mermaidBlockSpec.fetch!(makeSource(), {});
    expect(trusted).not.toBeNull();

    document.documentElement.dataset.themeMode = "light";
    const light = mermaidBlockSpec.fetch!(makeSource(), {})!;
    expect(light.key).not.toBe(trusted!.key);

    document.documentElement.dataset.themeMode = "dark";
    expect(mermaidBlockSpec.fetch!(makeSource(), {})!.key).toBe(trusted!.key);

    clearMermaidCache();
    expect(mermaidBlockSpec.fetch!(makeSource(), {})!.key).not.toBe(
      trusted!.key,
    );
  });

  it("returns the learned height, else the default box", () => {
    expect(mermaidBlockSpec.height(makeSource())).toBe(220);
  });

  it("renders SVG once the diagram runtime loads", async () => {
    const { mounted } = mount({}, trustedHost);
    expect(mounted.el.classList.contains("cm-mermaid-container")).toBe(true);
    // Pele is a lazy module: a placeholder shows first, then the SVG.
    expect(mounted.el.querySelector(".cm-mermaid-loading")).not.toBeNull();

    await vi.waitFor(() => {
      expect(mounted.el.querySelector(".cm-mermaid-svg svg")).not.toBeNull();
    });
    expect(mounted.el.querySelector(".cm-mermaid-loading")).toBeNull();
    mounted.el.remove();
  });

  it("reports a diagram it cannot render instead of loading a second engine", async () => {
    const { mounted } = mount({ body: "unknownDiagramType\n  foo" }, trustedHost);

    await vi.waitFor(() => {
      const text =
        mounted.el.querySelector(".cm-mermaid-error")?.textContent ?? "";
      expect(text).toContain("Diagram could not be rendered.");
      expect(text).toContain("Unsupported diagram type");
    });
    expect(mounted.el.querySelector(".cm-mermaid-loading")).toBeNull();
    expect(mounted.el.querySelector(".cm-mermaid-svg")).toBeNull();
    mounted.el.remove();
  });

  it("surfaces the renderer's parse error text", async () => {
    const { mounted } = mount({ body: "flowchart LR\n  A-->" }, trustedHost);

    await vi.waitFor(() => {
      expect(
        mounted.el.querySelector(".cm-mermaid-error")?.textContent ?? "",
      ).toContain("Parse error");
    });
    mounted.el.remove();
  });

  it("opens internal note links from diagram labels", async () => {
    const openLink = vi.fn();
    const { mounted } = mount(
      {
        body: "flowchart LR\n  A[Target Note]:::internal-link --> B[Other]",
      },
      { ...trustedHost, openLink },
    );

    await vi.waitFor(() => {
      expect(mounted.el.querySelector("a.internal-link")).not.toBeNull();
    });
    const anchor = mounted.el.querySelector("a.internal-link");
    expect(anchor).not.toBeNull();
    anchor!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(openLink).toHaveBeenCalledWith("Target Note", { mode: "current" });
    mounted.el.remove();
  });

  it("renders graph TD with subgraphs in vertical top-down layout (Obsidian parity)", async () => {
    const code = `graph TD
    subgraph Linux World
        L1["#!/bin/bash"] --> L2["systemd-run"]
        L2 --> L3["File Descriptors"]
    end
    subgraph z/OS Mainframe World
        M1["//JOB"] --> M2["//EXEC"]
        M2 --> M3["//DD"]
    end`;
    const { mounted } = mount(
      { body: code, text: "```mermaid\n" + code + "\n```" },
      trustedHost,
    );

    await vi.waitFor(() => {
      expect(mounted.el.querySelector(".cm-mermaid-svg svg")).not.toBeNull();
    });
    const svg = mounted.el.querySelector(".cm-mermaid-svg svg");
    const viewBox = svg?.getAttribute("viewBox");
    expect(viewBox).toBeDefined();
    // Width ~568, Height ~391 (vertical aspect ratio, NOT a horizontal strip).
    const parts = viewBox!.split(/\s+/).map(Number);
    expect(parts[2] ?? 0).toBeLessThan(800);
    expect(parts[3] ?? 0).toBeGreaterThan(250);
    mounted.el.remove();
  });

  it("renders the guard banner for an untrusted vault and never mounts the engine", () => {
    const { mounted } = mount();
    expect(mounted.el.classList.contains("mermaid-wrapper")).toBe(true);
    expect(mounted.el.classList.contains("is-guarded")).toBe(true);
    expect(
      mounted.el.querySelector(".mermaid-guard-title")?.textContent,
    ).toBe("Display Mermaid diagrams in this vault?");
    expect(
      mounted.el.querySelector(".mermaid-guard-description")?.textContent,
    ).toBe("Only allow if you trust the contents of this vault.");
    expect(mounted.el.querySelector(".mermaid-guard-btn")?.textContent).toBe(
      "Trust vault",
    );
    expect(
      mounted.el.querySelector(".mermaid-guard-source code")?.textContent,
    ).toBe("graph TD\n  A-->B");
    expect(mounted.el.querySelector(".cm-mermaid-svg")).toBeNull();
    expect(mounted.el.querySelector(".cm-mermaid-loading")).toBeNull();
    mounted.el.remove();
  });

  it("trusting the vault broadcasts a rebuild instead of refreshing in place", () => {
    const onAppearance = vi.fn();
    document.addEventListener(MERMAID_APPEARANCE_EVENT, onAppearance);
    let trusted = false;
    const host: BlockHost = {
      isMermaidTrusted: () => trusted,
      trustMermaidVault: () => {
        trusted = true;
      },
    };
    const { mounted } = mount({}, host);
    const before = mermaidBlockSpec.fetch!(makeSource(), host)!.key;

    mounted.el.querySelector<HTMLButtonElement>(".mermaid-guard-btn")!.click();

    expect(trusted).toBe(true);
    // The guard still shows the old markup: the widget never mutates itself.
    expect(mounted.el.classList.contains("is-guarded")).toBe(true);
    // Identity moved, so the rebuild that follows the event remounts it.
    expect(mermaidBlockSpec.fetch!(makeSource(), host)!.key).not.toBe(before);
    expect(onAppearance).toHaveBeenCalledTimes(1);
    document.removeEventListener(MERMAID_APPEARANCE_EVENT, onAppearance);
    mounted.el.remove();
  });

  it("revoking trust bumps the identity", () => {
    let trusted = true;
    const host: BlockHost = { isMermaidTrusted: () => trusted };
    const trustedKey = mermaidBlockSpec.fetch!(makeSource(), host)!.key;
    trusted = false;
    expect(mermaidBlockSpec.fetch!(makeSource(), host)!.key).not.toBe(trustedKey);
  });

  it("renders the code toggle in live mode only", () => {
    const live = makeUi(undefined, trustedHost);
    expect(
      mermaidBlockSpec
        .mount(makeSource(undefined, { mode: "live" }), live.ui)
        .el.querySelector(".cm-code-btn-toggle"),
    ).not.toBeNull();

    const reading = makeUi(undefined, trustedHost);
    expect(
      mermaidBlockSpec
        .mount(makeSource(undefined, { mode: "reading" }), reading.ui)
        .el.querySelector(".cm-code-btn-toggle"),
    ).toBeNull();
  });

  it("mounts two identical diagrams independently (no module widget set)", async () => {
    const a = mount({}, trustedHost);
    const b = mount({}, trustedHost);
    expect(a.mounted.el).not.toBe(b.mounted.el);
    await vi.waitFor(() => {
      expect(a.mounted.el.querySelector("svg")).not.toBeNull();
      expect(b.mounted.el.querySelector("svg")).not.toBeNull();
    });
    a.mounted.el.remove();
    b.mounted.el.remove();
  });
});

describe("mermaid block in the live-preview build", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.documentElement.dataset.themeMode = "dark";
  });

  it("creates a block widget for a ```mermaid fence with the caret outside", () => {
    const doc = "```mermaid\ngraph TD\n  A-->B\n```\n\nBelow text";
    const extensions: Extension[] = [
      markdown({ base: markdownLanguage, extensions: basaltMarkdownExtensions }),
      livePreviewPlugin,
      blockWidgetSpecsFacet.of(mermaidBlockSpec),
      blockHostFacet.of({}),
    ];
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions,
    });

    const build = buildPreviewState(state, false);
    let found = false;
    build.decorations.between(0, state.doc.length, (_f, _t, value) => {
      const spec = value.spec as
        | { block?: boolean; widget?: { descriptor?: { specId?: string } } }
        | undefined;
      if (spec?.widget?.descriptor?.specId === "mermaid") {
        found = true;
        expect(spec.block).toBe(true);
      }
    });
    expect(found).toBe(true);
  });
});
