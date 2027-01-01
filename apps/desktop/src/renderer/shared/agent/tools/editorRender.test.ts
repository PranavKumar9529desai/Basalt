// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearAppRuntime,
  setAppRuntime,
  type AppRuntimeLike,
} from "../../actions/appRuntimeRef";
import {
  createHostPresentation,
  type HostPresentation,
} from "../../app/hostPresentation";
import {
  EditorControllerRegistry,
  installEditorControllerRegistry,
} from "../../../features/editor/runtime";
import { editorRenderState } from "./editorRender";

function mockRect(
  el: Element,
  rect: { x: number; y: number; width: number; height: number },
): void {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      x: rect.x,
      y: rect.y,
      left: rect.x,
      top: rect.y,
      right: rect.x + rect.width,
      bottom: rect.y + rect.height,
      width: rect.width,
      height: rect.height,
      toJSON: () => ({}),
    }),
  });
}

let root: HTMLElement;
let scrollEl: HTMLElement;
let controllers: EditorControllerRegistry;
let host: HostPresentation;
let activeLeaf: Record<string, unknown>;

function setImageState(
  img: HTMLImageElement,
  state: { complete: boolean; naturalWidth: number; naturalHeight?: number },
): void {
  Object.defineProperty(img, "complete", {
    configurable: true,
    value: state.complete,
  });
  Object.defineProperty(img, "naturalWidth", {
    configurable: true,
    value: state.naturalWidth,
  });
  Object.defineProperty(img, "naturalHeight", {
    configurable: true,
    value: state.naturalHeight ?? (state.naturalWidth > 0 ? 80 : 0),
  });
}

function mountRichEditorDom(): void {
  root.innerHTML = "";
  const scroller = document.createElement("div");
  scroller.className = "cm-scroller";
  Object.defineProperty(scroller, "scrollTop", { configurable: true, value: 42 });
  Object.defineProperty(scroller, "scrollLeft", { configurable: true, value: 3 });
  Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: 1000 });
  Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 300 });
  Object.defineProperty(scroller, "scrollWidth", { configurable: true, value: 700 });
  Object.defineProperty(scroller, "clientWidth", { configurable: true, value: 500 });
  root.appendChild(scroller);
  scrollEl = scroller;
  const content = document.createElement("div");
  content.innerHTML = `
    <div class="cm-math-block"><span class="katex">x</span></div>
    <div class="cm-math-block"><span class="cm-math-error">err</span></div>
    <span class="cm-math-inline"><span class="katex">y</span></span>
    <div class="cm-math-loading">loading math</div>
    <div class="cm-mermaid-container"><div class="cm-mermaid-svg"><svg></svg></div></div>
    <div class="cm-mermaid-container"><div class="cm-mermaid-loading">rendering</div></div>
    <div class="cm-mermaid-container"><div class="cm-mermaid-error">bad</div></div>
    <div class="cm-mermaid-container is-guarded"><div class="mermaid-guard-header"><span class="mermaid-guard-title">Trust?</span><button class="mermaid-guard-btn">Trust vault</button></div></div>
    <div class="cm-embed-drawing-svg"><svg></svg></div>
    <div class="cm-embed-media">
      <svg></svg>
      <img class="loaded" src="a.png" alt="loaded" />
      <img class="pending" src="b.png" alt="pending" />
      <img class="broken" src="c.png" alt="broken" />
    </div>
    <div class="basalt-drawing"><canvas width="300" height="200"></canvas></div>
  `;
  scroller.appendChild(content);
  const images = Array.from(content.querySelectorAll<HTMLImageElement>("img"));
  const loaded = images.find((img) => img.classList.contains("loaded"))!;
  const pending = images.find((img) => img.classList.contains("pending"))!;
  const broken = images.find((img) => img.classList.contains("broken"))!;
  setImageState(loaded, { complete: true, naturalWidth: 120, naturalHeight: 80 });
  setImageState(pending, { complete: false, naturalWidth: 0 });
  setImageState(broken, { complete: true, naturalWidth: 0 });
  const guard = content.querySelector<HTMLElement>(".mermaid-guard-header")!;
  mockRect(guard, { x: 12, y: 30, width: 320, height: 70 });
  const canvas = content.querySelector<HTMLElement>("canvas")!;
  mockRect(canvas, { x: 20, y: 40, width: 300, height: 200 });
}

beforeEach(() => {
  root = document.createElement("div");
  root.className = "cm-editor";
  document.body.appendChild(root);
  controllers = new EditorControllerRegistry();
  installEditorControllerRegistry(controllers);
  host = createHostPresentation();
  activeLeaf = {
    id: "l1",
    viewType: "markdown",
    contentEl: root,
    state: { path: "note.md", title: "Note" },
  };
  mountRichEditorDom();
  const fakeView = {
    dom: root,
    scrollDOM: scrollEl,
    contentHeight: 900,
    hasFocus: false,
  };
  controllers.register(
    "l1",
    { getView: () => fakeView, activeTab: () => ({ viewType: "markdown", path: "note.md" }) } as never,
  );
  setAppRuntime({
    app: { editorControllers: controllers } as never,
    hostPresentation: host,
    workspace: {
      activeLeaf,
      getAllLeaves: () => [activeLeaf],
      getActiveNote: () => ({ path: "note.md", name: "Note" }),
    } as never,
    vaultPath: "/vault",
    flush: async () => "clean",
    dispose: () => {},
  } satisfies AppRuntimeLike);
});

afterEach(() => {
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-theme-mode");
  installEditorControllerRegistry(null);
  clearAppRuntime();
  host.dispose();
});

describe("editor_render_state", () => {
  it("reports math, mermaid, trust banner, images, embeds, excalidraw and scroll", async () => {
    const state = (await editorRenderState({})) as {
      path: string | null;
      viewType: string | null;
      hasEditor: boolean;
      katexBlocks: number;
      katexInline: number;
      katexLoading: number;
      katexErrors: number;
      mermaidSvgReady: number;
      mermaidPending: number;
      mermaidErrors: number;
      loadedImages: number;
      embedSvgs: number;
      excalidrawCanvas: number;
      scrollTop: number;
      scroll: {
        scrollTop: number;
        scrollLeft: number;
        scrollHeight: number;
        clientHeight: number;
        scrollWidth: number;
        clientWidth: number;
        contentHeight: number;
      };
      metrics: { scrollTop: number; contentHeight: number };
      visibilityState: string;
      hasFocus: boolean;
      mind?: unknown;
      math: {
        blocks: number;
        renderedBlocks: number;
        inline: number;
        katex: number;
        loading: number;
        errors: number;
      };
      mermaid: {
        blocks: number;
        svgReady: number;
        pending: number;
        errors: number;
        guarded: number;
        loading: number;
        trustBanner: {
          visible: boolean;
          guarded: number;
          guardHeaders: number;
          guardButtons: number;
          title: string | null;
          buttonLabel: string | null;
          box: unknown;
        };
      };
      images: { total: number; loaded: number; pending: number; broken: number; items: unknown[] };
      embeds: { svgs: number; drawingSvgs: number; mediaSvgs: number };
      excalidraw: { present: boolean; canvasCount: number; canvases: unknown[] };
      trustBanner: { visible: boolean };
      vaultTrusted: boolean | null;
    };
    expect(state).toMatchObject({
      path: "note.md",
      viewType: "markdown",
      hasEditor: true,
      katexBlocks: 2,
      katexInline: 1,
      katexLoading: 1,
      katexErrors: 1,
      mermaidSvgReady: 1,
      mermaidPending: 1,
      mermaidErrors: 1,
      loadedImages: 1,
      embedSvgs: 2,
      excalidrawCanvas: 1,
      scrollTop: 42,
    });
    expect(state.math).toEqual({
      blocks: 2,
      renderedBlocks: 1,
      inline: 1,
      katex: 2,
      loading: 1,
      errors: 1,
    });
    expect(state.mermaid).toMatchObject({
      blocks: 4,
      svgReady: 1,
      pending: 1,
      errors: 1,
      guarded: 1,
      loading: 1,
    });
    expect(state.mermaid.trustBanner).toMatchObject({
      visible: true,
      guarded: 1,
      guardHeaders: 1,
      guardButtons: 1,
      title: "Trust?",
      buttonLabel: "Trust vault",
      box: { x: 12, y: 30, width: 320, height: 70 },
    });
    expect(state.trustBanner.visible).toBe(true);
    expect(state.images).toMatchObject({
      total: 3,
      loaded: 1,
      pending: 1,
      broken: 1,
    });
    expect(state.images.items).toHaveLength(3);
    expect(state.embeds).toEqual({
      svgs: 2,
      drawingSvgs: 1,
      mediaSvgs: 1,
      loading: 0,
    });
    expect(state.excalidraw).toMatchObject({ present: true, canvasCount: 1 });
    expect(state.excalidraw.canvases[0]).toMatchObject({
      width: 300,
      height: 200,
      box: { x: 20, y: 40, width: 300, height: 200 },
    });
    expect(state.scroll).toEqual({
      scrollTop: 42,
      scrollLeft: 3,
      scrollHeight: 1000,
      scrollWidth: 700,
      clientHeight: 300,
      clientWidth: 500,
      contentHeight: 900,
    });
    expect(state.metrics).toEqual(state.scroll);
    expect(state.visibilityState).toBe("visible");
    expect(typeof state.hasFocus).toBe("boolean");
    expect(state.vaultTrusted).toBe(false);
  });

  it("trustVault writes mermaidVaultTrust and clears the guard banner on rebuild", async () => {
    let appearanceEvents = 0;
    const listener = () => {
      appearanceEvents += 1;
      root
        .querySelectorAll(".cm-mermaid-container.is-guarded, .mermaid-guard-header")
        .forEach((node) => node.remove());
    };
    document.addEventListener("basalt:mermaid-appearance", listener);
    try {
      const state = (await editorRenderState({ trustVault: true })) as {
        trustVaultAction: boolean;
        vaultTrusted: boolean | null;
        mermaidErrors: number;
        mermaidPending: number;
        trustBanner: { visible: boolean; guarded: number };
      };
      expect(state.trustVaultAction).toBe(true);
      expect(state.vaultTrusted).toBe(true);
      expect(state.trustBanner.visible).toBe(false);
      expect(state.trustBanner.guarded).toBe(0);
      expect(state.mermaidErrors).toBe(1);
      expect(state.mermaidPending).toBe(1);
      expect(host.settingsData.getRaw("mermaidVaultTrust")).toBe(true);
      expect(appearanceEvents).toBeGreaterThan(0);
    } finally {
      document.removeEventListener("basalt:mermaid-appearance", listener);
    }
  });

  it("resolves a named path and rejects missing targets", async () => {
    const state = (await editorRenderState({ path: "note.md" })) as {
      path: string | null;
    };
    expect(state.path).toBe("note.md");
    await expect(editorRenderState({ path: "missing.md" })).rejects.toThrow(
      /no editor or leaf for "missing\.md"/,
    );
  });

  it("rejects when there is no active editor or leaf", async () => {
    clearAppRuntime();
    await expect(editorRenderState({})).rejects.toThrow(
      /no active editor or leaf/,
    );
  });
});
