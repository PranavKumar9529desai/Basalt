// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { previewAudit } from "./previewAudit";

function mockRect(el: Element, rect: Partial<DOMRect>) {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      left: rect.left ?? 0,
      top: rect.top ?? 0,
      right: (rect.left ?? 0) + (rect.width ?? 0),
      bottom: (rect.top ?? 0) + (rect.height ?? 0),
      width: rect.width ?? 0,
      height: rect.height ?? 0,
      x: rect.left ?? 0,
      y: rect.top ?? 0,
      toJSON: () => ({}),
    }),
  });
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("previewAudit", () => {
  it("flags collapsed non-icon SVGs inside card frames", () => {
    document.body.innerHTML = `
      <div data-note-card="sketch.excalidraw">
        <div data-preview-frame="contain">
          <svg class="excalidraw-svg"></svg>
        </div>
      </div>
    `;
    const frame = document.querySelector("[data-preview-frame]")!;
    const svg = document.querySelector("svg")!;
    mockRect(frame, { left: 0, top: 0, width: 200, height: 200 });
    mockRect(svg, { left: 92, top: 92, width: 16, height: 16 });

    const result = previewAudit({ scope: "cards" });
    expect(result.ok).toBe(false);
    expect(result.counts["svg-collapsed"]).toBe(1);
    expect(result.issues[0]?.path).toBe("sketch.excalidraw");
  });

  it("flags horizontal overflow and off-center .cm-embed-media", () => {
    document.body.innerHTML = `
      <div data-note-card="note.md">
        <div data-preview-frame="page">
          <div class="cm-content">
            <div class="cm-embed-media">
              <img src="asset://localhost/logo.png" />
            </div>
          </div>
        </div>
      </div>
    `;
    const frame = document.querySelector("[data-preview-frame]")!;
    const content = document.querySelector(".cm-content")!;
    const media = document.querySelector(".cm-embed-media")!;
    const img = document.querySelector("img")!;
    mockRect(frame, { left: 0, top: 0, width: 200, height: 220 });
    mockRect(content, { left: 0, top: 0, width: 200, height: 220 });
    mockRect(media, { left: 60, top: 20, width: 170, height: 100 });
    mockRect(img, { left: 60, top: 20, width: 170, height: 100 });
    Object.defineProperty(img, "complete", { value: true });
    Object.defineProperty(img, "naturalWidth", { value: 400 });

    const result = previewAudit({ scope: "cards" });
    expect(result.ok).toBe(false);
    expect(result.counts["horizontal-overflow"]).toBeGreaterThanOrEqual(1);
    expect(result.counts["off-center"]).toBe(1);
  });

  it("passes when SVG and centered media fit cleanly inside frame", () => {
    document.body.innerHTML = `
      <div data-note-card="clean.md">
        <div data-preview-frame="page">
          <div class="cm-content">
            <div class="cm-embed-media">
              <img src="asset://localhost/logo.png" />
            </div>
          </div>
        </div>
      </div>
    `;
    const frame = document.querySelector("[data-preview-frame]")!;
    const content = document.querySelector(".cm-content")!;
    const media = document.querySelector(".cm-embed-media")!;
    const img = document.querySelector("img")!;
    mockRect(frame, { left: 0, top: 0, width: 200, height: 220 });
    mockRect(content, { left: 0, top: 0, width: 200, height: 220 });
    mockRect(media, { left: 25, top: 20, width: 150, height: 100 });
    mockRect(img, { left: 25, top: 20, width: 150, height: 100 });
    Object.defineProperty(img, "complete", { value: true });
    Object.defineProperty(img, "naturalWidth", { value: 400 });

    const result = previewAudit({ scope: "cards" });
    expect(result.ok).toBe(true);
    expect(result.inspected).toBe(1);
  });
});
