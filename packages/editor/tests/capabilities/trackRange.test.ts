import { describe, expect, it, vi } from "vitest";
import type { EditorView } from "@codemirror/view";
import {
  createEditorCapabilities,
  editorCapabilitiesExtension,
} from "../../src/capabilities";

function harness() {
  let coords: DOMRect | null = null;
  const frames: Array<() => void> = [];
  const queued: Array<() => void> = [];
  const view = {
    state: { doc: { length: 20 } },
    plugin: () => ({}),
    coordsAtPos: () => coords,
    scrollDOM: {
      getBoundingClientRect: () => new DOMRect(0, 0, 500, 500),
    },
    dom: {
      ownerDocument: {
        defaultView: {
          requestAnimationFrame(callback: FrameRequestCallback) {
            frames.push(() => callback(0));
            return frames.length;
          },
        },
      },
    },
    requestMeasure(request: {
      read?: () => void;
    }) {
      if (request.read) queued.push(request.read);
    },
  } as unknown as EditorView;
  return {
    caps: createEditorCapabilities(view),
    frames,
    queued,
    setCoords(next: DOMRect | null) {
      coords = next;
    },
    runFrame() {
      frames.shift()?.();
    },
    runLastQueued() {
      queued.pop()?.();
    },
  };
}

const rect = new DOMRect(10, 20, 40, 10);

describe("EditorCapabilities.trackRange", () => {
  it("flushes the initial measurement from its microtask without a frame", async () => {
    const h = harness();
    h.setCoords(rect);
    const listener = vi.fn();
    const stop = h.caps.trackRange(() => ({ from: 0, to: 3 }), listener);

    expect(listener).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledWith(rect);
    expect(h.frames).toHaveLength(0);
    stop();
  });

  it("retries at most two frames when layout is not ready", async () => {
    const h = harness();
    const listener = vi.fn();
    const stop = h.caps.trackRange(() => ({ from: 0, to: 3 }), listener);

    // The opening update's requestMeasure is still pending (throttled rAF);
    // the microtask fallback takes the first miss.
    await Promise.resolve();
    expect(h.frames).toHaveLength(1);
    expect(listener).not.toHaveBeenCalled();

    h.runFrame();
    h.runLastQueued();
    expect(h.frames).toHaveLength(1);
    expect(listener).not.toHaveBeenCalled();

    h.runFrame();
    h.runLastQueued();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(null);
    expect(h.frames).toHaveLength(0);
    stop();
  });

  it("resets the retry budget after a successful measurement", async () => {
    const h = harness();
    const listener = vi.fn();
    const stop = h.caps.trackRange(() => ({ from: 0, to: 3 }), listener);

    await Promise.resolve();
    expect(h.frames).toHaveLength(1);
    h.setCoords(rect);
    h.runFrame();
    h.runLastQueued();
    expect(listener).toHaveBeenLastCalledWith(rect);

    // Trigger two fresh transient misses through the pending opening measure
    // and one retry frame. A reset budget survives both without publishing null.
    h.setCoords(null);
    h.queued.shift()?.();
    expect(h.frames).toHaveLength(1);
    expect(listener).toHaveBeenLastCalledWith(rect);

    h.runFrame();
    h.runLastQueued();
    expect(h.frames).toHaveLength(1);
    expect(listener).toHaveBeenLastCalledWith(rect);

    h.runFrame();
    h.runLastQueued();
    expect(listener).toHaveBeenLastCalledWith(null);
    stop();
  });

  it("requires the capabilities extension", () => {
    const view = {
      plugin: () => null,
    } as unknown as EditorView;
    const caps = createEditorCapabilities(view);
    expect(editorCapabilitiesExtension).toBeDefined();
    expect(() => caps.trackRange(() => null, () => {})).toThrow(
      /editorCapabilitiesExtension/,
    );
  });
});
