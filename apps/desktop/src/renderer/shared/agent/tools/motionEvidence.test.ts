// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { collectAnimations, collectDragEvidence } from "./motionEvidence";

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

afterEach(() => {
  document.body.innerHTML = "";
});

describe("motion evidence", () => {
  it("collects deduped WAAPI records with target geometry and timing", () => {
    const root = document.createElement("div");
    const row = document.createElement("div");
    row.setAttribute("data-reflow-key", "alpha");
    row.setAttribute("role", "option");
    row.id = "row-a";
    mockRect(row, { x: 10, y: 20, width: 120, height: 28 });
    const fakeAnimation = {
      id: "flip-in",
      playState: "running",
      currentTime: 80,
      playbackRate: 1,
      pending: false,
      effect: {
        target: row,
        getComputedTiming: () => ({ duration: 180, iterations: 1 }),
      },
    } as unknown as Animation;
    Object.defineProperty(row, "getAnimations", {
      configurable: true,
      value: () => [fakeAnimation],
    });
    const child = document.createElement("span");
    mockRect(child, { x: 14, y: 24, width: 40, height: 16 });
    Object.defineProperty(child, "getAnimations", {
      configurable: true,
      value: () => [fakeAnimation],
    });
    row.appendChild(child);
    root.appendChild(row);
    document.body.appendChild(root);

    const records = collectAnimations(root);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      kind: "waapi",
      name: "flip-in",
      playState: "running",
      currentTime: 80,
      durationMs: 180,
      iterations: 1,
      box: { x: 10, y: 20, width: 120, height: 28 },
    });
    expect(records[0]?.target).toContain("#row-a");
  });

  it("returns no records when getAnimations is unavailable or empty", () => {
    const root = document.createElement("div");
    const row = document.createElement("div");
    Object.defineProperty(row, "getAnimations", {
      configurable: true,
      value: () => [],
    });
    root.appendChild(row);
    expect(collectAnimations(root)).toEqual([]);
    expect(collectAnimations(null)).toEqual([]);
  });

  it("collects drag ghosts, drop indicators and shield geometry", () => {
    const ghost = document.createElement("div");
    ghost.dataset.fileDragGhost = "";
    ghost.textContent = "note.md";
    mockRect(ghost, { x: 40, y: 50, width: 160, height: 24 });
    const indicator = document.createElement("div");
    indicator.dataset.testid = "bookmark-drop-indicator";
    mockRect(indicator, { x: 12, y: 100, width: 180, height: 2 });
    const overlay = document.createElement("div");
    overlay.className = "workspace-drop-overlay";
    overlay.dataset.dropKind = "tab";
    overlay.dataset.dropSide = "right";
    mockRect(overlay, { x: 300, y: 0, width: 200, height: 500 });
    const shield = document.createElement("div");
    shield.dataset.dragShield = "";
    mockRect(shield, { x: 0, y: 0, width: 800, height: 600 });
    document.body.append(ghost, indicator, overlay, shield);

    const evidence = collectDragEvidence();
    expect(evidence.dragGhosts).toHaveLength(1);
    expect(evidence.dragGhosts[0]).toMatchObject({
      kind: "file",
      box: { x: 40, y: 50, width: 160, height: 24 },
      textSample: "note.md",
    });
    expect(evidence.dropIndicators.map((entry) => entry.kind)).toEqual(
      expect.arrayContaining(["bookmark-drop", "workspace-drop:tab"]),
    );
    const bookmark = evidence.dropIndicators.find(
      (entry) => entry.kind === "bookmark-drop",
    );
    expect(bookmark?.box).toEqual({ x: 12, y: 100, width: 180, height: 2 });
    expect(evidence.dragShield).toEqual({
      present: true,
      box: { x: 0, y: 0, width: 800, height: 600 },
    });
  });

  it("reports an absent shield and empty arrays on a clean document", () => {
    expect(collectDragEvidence()).toEqual({
      dragGhosts: [],
      dropIndicators: [],
      dragShield: { present: false, box: null },
    });
  });
});
