// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CanvasChromeHost, CanvasMenuHandle } from "./chrome/chromeHost";
import type { CanvasActions } from "./viewActions";
import { createCanvasMenus } from "./viewMenus";
import type { CanvasPickers } from "./viewPickers";

interface EdgeMenuHarness {
  handlers: {
    onAddCard: () => void;
    onAddNote: () => void;
    onAddMedia: () => void;
    onDismiss: () => void;
  };
  handle: CanvasMenuHandle;
}

function setup(readOnly = false) {
  const wrapperEl = document.createElement("div");
  wrapperEl.getBoundingClientRect = () => ({
    x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100,
    toJSON: () => ({}),
  });
  document.body.appendChild(wrapperEl);

  const edgeMenus: EdgeMenuHarness[] = [];
  const showEdgeDropMenu = vi.fn((_anchor, handlers) => {
    const handle: CanvasMenuHandle = { dismiss: vi.fn() };
    edgeMenus.push({ handlers, handle });
    return handle;
  });
  const chrome = { showEdgeDropMenu } as unknown as CanvasChromeHost;
  const addConnectedText = vi.fn();
  const actions = () => ({ addConnectedText }) as unknown as CanvasActions;
  const openNote = vi.fn();
  const openAsset = vi.fn();
  const pickers = { openNote, openAsset } as unknown as CanvasPickers;
  const onSettleConnect = vi.fn();

  const menus = createCanvasMenus({
    wrapperEl,
    chrome: () => chrome,
    actions,
    pickers,
    transfer: () => null,
    isReadOnly: () => readOnly,
    openNote: vi.fn(),
    onSettleConnect,
  });

  return { wrapperEl, menus, showEdgeDropMenu, edgeMenus, addConnectedText, openNote, openAsset, onSettleConnect };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("createCanvasMenus edge-drop handoff", () => {
  it("opens the menu, creates a connected card, and settles the ghost", () => {
    const h = setup();
    expect(h.menus.showEdgeDrop({ x: 10, y: 20 }, { x: 100, y: 80 }, "a", "right")).toBe(true);
    expect(h.showEdgeDropMenu).toHaveBeenCalledOnce();

    h.edgeMenus[0]!.handlers.onAddCard();
    expect(h.addConnectedText).toHaveBeenCalledOnce();
    expect(h.onSettleConnect).toHaveBeenCalledOnce();
  });

  it("settles when the menu dismisses", () => {
    const h = setup();
    h.menus.showEdgeDrop({ x: 0, y: 0 }, { x: 10, y: 10 }, "a", "right");
    h.edgeMenus[0]!.handlers.onDismiss();
    expect(h.onSettleConnect).toHaveBeenCalledOnce();
  });

  it("does not open in read-only mode and reports that it declined the ghost", () => {
    const h = setup(true);
    expect(h.menus.showEdgeDrop({ x: 0, y: 0 }, { x: 10, y: 10 }, "a", "right")).toBe(false);
    expect(h.showEdgeDropMenu).not.toHaveBeenCalled();
    expect(h.onSettleConnect).not.toHaveBeenCalled();
  });

  it("ignores dismissal from a superseded menu and settles only the current one", () => {
    const h = setup();
    h.menus.showEdgeDrop({ x: 0, y: 0 }, { x: 10, y: 10 }, "a", "right");
    const first = h.edgeMenus[0]!;

    h.menus.showEdgeDrop({ x: 1, y: 1 }, { x: 20, y: 20 }, "a", "right");
    const second = h.edgeMenus[1]!;

    expect(first.handle.dismiss).toHaveBeenCalledOnce();
    first.handlers.onDismiss();
    expect(h.onSettleConnect).not.toHaveBeenCalled();

    second.handlers.onDismiss();
    expect(h.onSettleConnect).toHaveBeenCalledOnce();
  });

  it("settles the current ghost when menus are dismissed globally", () => {
    const h = setup();
    h.menus.showEdgeDrop({ x: 0, y: 0 }, { x: 10, y: 10 }, "a", "right");
    h.menus.dismiss();
    expect(h.onSettleConnect).toHaveBeenCalledOnce();
  });
});
