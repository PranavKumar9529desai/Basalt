// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  restoreScrollOffsets,
  snapshotScrollOffsets,
  withScrollPreservation,
} from "./scrollPreservation";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function container(className?: string): HTMLDivElement {
  const el = document.createElement("div");
  if (className) el.className = className;
  return el;
}

describe("targeted scroll capture", () => {
  it("queries only the leaf scroll containers, never a wildcard walk", () => {
    const root = container();
    root.append(
      container("view-content"),
      container("cm-scroller"),
      container(),
    );
    const querySelectorAll = vi.spyOn(root, "querySelectorAll");

    snapshotScrollOffsets(root);

    expect(querySelectorAll).toHaveBeenCalledWith(
      ".view-content, .cm-scroller, [data-scroll-preserve]",
    );
    expect(querySelectorAll).not.toHaveBeenCalledWith("*");
  });

  it("restores view-content, cm-scroller, and opt-in offsets across a reparent", () => {
    const origin = container();
    const root = container();
    const content = container("view-content");
    const scroller = container("cm-scroller");
    const optIn = container();
    optIn.dataset.scrollPreserve = "";
    const plain = container();
    root.append(content, scroller, optIn, plain);
    origin.append(root);
    document.body.append(origin);

    content.scrollTop = 12;
    content.scrollLeft = 1;
    scroller.scrollTop = 34;
    scroller.scrollLeft = 2;
    optIn.scrollTop = 56;
    optIn.scrollLeft = 3;
    plain.scrollTop = 78;

    const destination = container();
    document.body.append(destination);

    withScrollPreservation(root, () => {
      destination.appendChild(root);
      content.scrollTop = 0;
      content.scrollLeft = 0;
      scroller.scrollTop = 0;
      scroller.scrollLeft = 0;
      optIn.scrollTop = 0;
      optIn.scrollLeft = 0;
      plain.scrollTop = 0;
    });

    expect(content.scrollTop).toBe(12);
    expect(content.scrollLeft).toBe(1);
    expect(scroller.scrollTop).toBe(34);
    expect(scroller.scrollLeft).toBe(2);
    expect(optIn.scrollTop).toBe(56);
    expect(optIn.scrollLeft).toBe(3);
    expect(plain.scrollTop).toBe(0);
  });

  it("restores a snapshot taken before the move", () => {
    const root = container();
    const content = container("view-content");
    root.append(content);

    content.scrollTop = 40;
    const snapshot = snapshotScrollOffsets(root);
    content.scrollTop = 0;

    restoreScrollOffsets(root, snapshot);

    expect(content.scrollTop).toBe(40);
  });
});
