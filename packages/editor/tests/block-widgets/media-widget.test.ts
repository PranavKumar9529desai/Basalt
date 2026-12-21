/**
 * Media block widget — the kernel contract for images/audio/video/pdf.
 *
 * The reveal contract is the same primitive the math block uses: the caret
 * strictly inside the embed keeps the source visible and mounts the same spec
 * again below the line with `source.revealed`; at rest the source is replaced
 * by the widget. Chrome is one container with source + zoom.
 */
import { describe, expect, it, vi } from "vitest";
import type { Extension } from "@codemirror/state";
import { resolveAssetFacet } from "../../src/facets";
import {
  blockHostFacet,
  blockWidgetKernel,
  blockWidgetSpecsFacet,
  type BlockSource,
} from "../../src/block-widgets/registry";
import { mediaBlockSpec } from "../../src/block-widgets/media-widget";
import { buildPreviewState } from "../../src/preview/collector";
import { testMarkdownFixture } from "../_helpers";
import { blockUi, type FakeBlockUi } from "../_helpers/block-widget";

const resolveAsset = (target: string): string | null =>
  target.endsWith(".png") ||
  target.endsWith(".mp4") ||
  target.endsWith(".mp3") ||
  target.endsWith(".pdf")
    ? `asset:///vault/${target}`
    : null;

const mediaExtensions: Extension[] = [
  resolveAssetFacet.of(resolveAsset),
  blockWidgetSpecsFacet.of(mediaBlockSpec),
  blockHostFacet.of({ resolveAsset }),
  blockWidgetKernel,
];

function wikiSource(
  text: string,
  over: Partial<BlockSource> = {},
): BlockSource {
  return {
    text,
    content: text,
    prefix: "",
    body: text,
    info: `!${text.slice(2, -2).split("|")[0]}`,
    from: 10,
    to: 10 + text.length,
    mode: "live",
    raw: false,
    revealed: false,
    write: (content) => content,
    ...over,
  };
}

function mount(
  text: string,
  over: Partial<BlockSource> = {},
): { el: HTMLElement; fake: FakeBlockUi<null> } {
  const fake = blockUi<null>({ status: "idle" }, { resolveAsset });
  const mounted = mediaBlockSpec.mount(wikiSource(text, over), fake.ui);
  return { el: mounted.el, fake };
}

describe("media spec — decoration contract", () => {
  it("resolves media against the surface's source path", () => {
    const resolve = vi.fn(
      (target: string, sourcePath?: string) =>
        `asset:///vault/${sourcePath ?? ""}/${target}`,
    );
    const fake = blockUi<null>(
      { status: "idle" },
      { resolveAsset: resolve, sourcePath: () => "notes/Host.md" },
    );
    const mounted = mediaBlockSpec.mount(wikiSource("[[pic.png]]"), fake.ui);
    expect(resolve).toHaveBeenCalledWith("pic.png", "notes/Host.md");
    expect((mounted.el.querySelector("img") as HTMLImageElement).src).toContain(
      "notes/Host.md/pic.png",
    );
  });

  it("replaces the embed at rest", () => {
    const doc = "above\n![[pic.png]]";
    const from = doc.indexOf("![[");
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: [mediaExtensions],
    });
    expect(report).toHaveReplace(from, doc.length, "BlockWidget");
  });

  it("keeps rendered images on bare caret and mounts beside-source copy for video/audio/pdf", () => {
    const imgDoc = "![[pic.png]]\n\ntail";
    const imgFixture = testMarkdownFixture(imgDoc, {
      selection: 5,
      extensions: [mediaExtensions],
    });
    const imgPreview = buildPreviewState(imgFixture.state, true);
    let imgReplaced = false;
    imgPreview.decorations.between(0, imgDoc.length, (from, to, deco) => {
      if (deco.spec?.widget && from < to) imgReplaced = true;
    });
    expect(imgReplaced).toBe(true);

    const doc = "![[clip.mp4]]\n\ntail";
    const fixture = testMarkdownFixture(doc, {
      selection: 5,
      extensions: [mediaExtensions],
    });
    const preview = buildPreviewState(fixture.state, true);
    const points: { from: number; to: number; revealed?: boolean; block?: boolean }[] = [];
    let replaced = false;
    preview.decorations.between(0, doc.length, (from, to, deco) => {
      const widget = deco.spec?.widget as
        | { descriptor?: { source?: { revealed?: boolean } } }
        | undefined;
      if (!widget) return;
      if (from < to) replaced = true;
      else {
        points.push({
          from,
          to,
          revealed: widget.descriptor?.source?.revealed,
          block: deco.spec?.block,
        });
      }
    });
    expect(replaced).toBe(false);
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({
      from: doc.indexOf("\n"),
      to: doc.indexOf("\n"),
      revealed: true,
      block: true,
    });
  });

  it("does not mount a beside-source copy for an inline audio/video/pdf embed", () => {
    const doc = "x ![[clip.mp4]] y";
    const fixture = testMarkdownFixture(doc, {
      selection: 6,
      extensions: [mediaExtensions],
    });
    const preview = buildPreviewState(fixture.state, true);
    let points = 0;
    let replaced = false;
    preview.decorations.between(0, doc.length, (from, to, deco) => {
      if (!deco.spec?.widget) return;
      if (from < to) replaced = true;
      else points += 1;
    });
    expect(replaced).toBe(false);
    expect(points).toBe(0);
  });

  it("claims markdown images with their dimensions", () => {
    const doc = "above\n![alt|320x180](pic.png)";
    const from = doc.indexOf("![");
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: [mediaExtensions],
    });
    expect(report).toHaveReplace(from, doc.length, "BlockWidget");
  });

  it("renders a data URL image as media", () => {
    const doc = "above\n![x](data:image/png;base64,AAAA)";
    const from = doc.indexOf("![");
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: [mediaExtensions],
    });
    expect(report).toHaveReplace(from, doc.length, "BlockWidget");
  });

  it("renders media in reading mode and never mounts a preview", () => {
    const { report } = testMarkdownFixture("![[pic.png]]", {
      selection: 5,
      renderMode: "reading",
      extensions: [mediaExtensions],
    });
    expect(report).toHaveReplace(0, 12, "BlockWidget");
  });
});

describe("media spec — DOM", () => {
  it("builds the image with dimensions and one two-action chrome", () => {
    const { el } = mount("[[pic.png|320x180]]");
    const img = el.querySelector("img")!;
    expect(img.getAttribute("width")).toBe("320");
    expect(img.getAttribute("height")).toBe("180");
    expect(el.style.width).toBe("320px");
    expect(el.querySelector(".cm-embed-resize-handle")).not.toBeNull();

    const actions = el.querySelectorAll(".cm-embed-action");
    expect(actions).toHaveLength(2);
    expect(el.querySelector(".cm-embed-action-source")).not.toBeNull();
    expect(el.querySelector(".cm-embed-action-zoom")).not.toBeNull();
  });

  it("drops chrome and the resize handle on the revealed copy", () => {
    const { el } = mount("[[pic.png]]", { revealed: true });
    expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(el.querySelector(".cm-embed-actions")).toBeNull();
    expect(el.querySelector(".cm-embed-resize-handle")).toBeNull();
  });

  it("renders no chrome in reading mode", () => {
    const { el } = mount("[[pic.png]]", { mode: "reading" });
    expect(el.querySelector(".cm-embed-actions")).toBeNull();
    expect(el.querySelector(".cm-embed-resize-handle")).toBeNull();
  });

  it("gives video and pdf the source action but no zoom", () => {
    const video = mount("[[clip.mp4]]");
    expect(video.el.querySelectorAll(".cm-embed-action")).toHaveLength(1);
    expect(video.el.querySelector(".cm-embed-action-zoom")).toBeNull();

    const pdf = mount("[[doc.pdf]]");
    expect(pdf.el.querySelectorAll(".cm-embed-action")).toHaveLength(1);
    expect(pdf.el.querySelector(".cm-embed-action-zoom")).toBeNull();
  });

  it("targets the URL segment when the source action fires", () => {
    const source = wikiSource("[[pic.png|300]]");
    // url starts at doc offset 12 (`![[` before it; source.from is 10).
    expect(mediaBlockSpec.contentSpan!(source)).toEqual({ from: 12, to: 19 });
    const { el, fake } = mount("[[pic.png|300]]");
    el.querySelector(".cm-embed-action-source")!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(fake.reveal).toHaveBeenCalledWith(0);
  });

  it("opens the lightbox from the zoom action", () => {
    const { el, fake } = mount("[[pic.png]]");
    el.querySelector(".cm-embed-action-zoom")!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
    expect(fake.openImage).toHaveBeenCalledTimes(1);
    expect(fake.openImage).toHaveBeenCalledWith("pic.png", expect.anything());
  });

  it("selects on the first click and opens the viewer on the second", () => {
    const { el, fake } = mount("[[pic.png]]");
    const img = el.querySelector("img")!;

    img.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(fake.select).toHaveBeenCalledTimes(1);
    expect(fake.openImage).not.toHaveBeenCalled();

    fake.isSelected.mockReturnValue(true);
    img.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(fake.openImage).toHaveBeenCalledTimes(1);
  });

  it("opens the viewer directly in reading mode", () => {
    const { el, fake } = mount("[[pic.png]]", { mode: "reading" });
    el.querySelector("img")!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(fake.select).not.toHaveBeenCalled();
    expect(fake.openImage).toHaveBeenCalledTimes(1);
  });

  it("forwards a contextmenu with the media kind", () => {
    const { el, fake } = mount("[[pic.png]]");
    el.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
    expect(fake.contextMenu).toHaveBeenCalledTimes(1);
    expect(fake.contextMenu.mock.calls[0]?.[1]).toBe("image");
  });

  it("keeps the beside-source copy and reading mode free of the embed menu", () => {
    const revealed = mount("[[pic.png]]", { revealed: true });
    revealed.el.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
    expect(revealed.fake.contextMenu).not.toHaveBeenCalled();

    const reading = mount("[[pic.png]]", { mode: "reading" });
    reading.el.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
    expect(reading.fake.contextMenu).not.toHaveBeenCalled();
  });

  it("re-measures after a lazy image decodes", () => {
    const { el, fake } = mount("[[pic.png]]");
    const img = el.querySelector("img")!;
    Object.defineProperty(img, "naturalWidth", { value: 640, configurable: true });
    Object.defineProperty(img, "naturalHeight", { value: 480, configurable: true });
    img.dispatchEvent(new Event("load"));
    expect(fake.measure).toHaveBeenCalled();
  });

  it("renders a fallback, never a broken <img>, when the host cannot resolve", () => {
    const fake = blockUi<null>({ status: "idle" }, { resolveAsset: () => null });
    const mounted = mediaBlockSpec.mount(wikiSource("[[ghost.png]]"), fake.ui);
    expect(mounted.el.querySelector("img")).toBeNull();
    expect(mounted.el.textContent).toContain("ghost.png");
  });

  it("writes the resized width back into the markdown source", () => {
    const { el, fake } = mount("[[pic.png]]");
    const img = el.querySelector("img")!;
    Object.defineProperty(img, "offsetWidth", { value: 300, configurable: true });
    Object.defineProperty(img, "offsetHeight", { value: 200, configurable: true });

    const handle = el.querySelector(".cm-embed-resize-handle")!;
    Object.defineProperty(handle, "setPointerCapture", {
      value: () => {},
      configurable: true,
    });
    Object.defineProperty(handle, "releasePointerCapture", {
      value: () => {},
      configurable: true,
    });
    handle.dispatchEvent(
      new MouseEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        clientX: 100,
      }),
    );
    handle.dispatchEvent(
      new MouseEvent("pointermove", { bubbles: true, clientX: 150 }),
    );
    handle.dispatchEvent(
      new MouseEvent("pointerup", { bubbles: true, clientX: 150 }),
    );

    expect(fake.edit).toHaveBeenCalled();
    const change = fake.edit.mock.calls[0][0] as { insert: string; expect: string };
    expect(change.expect).toBe("[[pic.png]]");
    expect(change.insert).toBe("[[pic.png|350]]");
  });
});
