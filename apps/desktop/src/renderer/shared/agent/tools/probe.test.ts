import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@workspace/commands/pure", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@workspace/commands/pure")>();
  return {
    ...actual,
    commandService: { execute: vi.fn(() => true) },
  };
});
vi.mock("../../../features/settings", () => ({ setSetting: vi.fn() }));
vi.mock("../../perf/reactCommitProbe", () => ({ installReactCommitProbe: vi.fn() }));
vi.mock("./probe-ipc", () => ({
  beginInvokeCount: vi.fn(),
  endInvokeCount: vi.fn(),
  invokeTimeline: () => ({ count: 0, calls: [] }),
}));

import { action, begin, finish } from "./probe";
import {
  clearAppRuntime,
  setAppRuntime,
} from "../../actions/appRuntimeRef";

const animation = { playState: "running" } as Animation;

function setHidden(hidden: boolean): void {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: hidden,
  });
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: hidden ? "hidden" : "visible",
  });
}

beforeEach(() => {
  setAppRuntime({
    app: { commands: { execute: () => true } } as never,
    workspace: {} as never,
    vaultPath: null,
    flush: async () => "clean",
    dispose: () => {},
  });
  setHidden(false);
  document.body.innerHTML = `
    <input aria-controls="command-palette-results" />
    <div id="command-palette-results" role="listbox">
      <div data-reflow-key="a" style="transform: translateY(4px)">
        <div role="option" id="palette-item-a">a</div>
      </div>
      <div data-reflow-key="b" style="transform: translateY(44px)">
        <div role="option" id="palette-item-b">b</div>
      </div>
    </div>`;
  for (const row of document.querySelectorAll<HTMLElement>('[data-reflow-key]')) {
    Object.defineProperty(row, "getAnimations", {
      configurable: true,
      value: () => [animation],
    });
  }
  Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", {
    configurable: true,
    writable: true,
    value: () => ({
      x: 0, y: 0, left: 0, top: 0, right: 600, bottom: 320,
      width: 600, height: 320, toJSON: () => ({}),
    }),
  });
});

afterEach(() => {
  setHidden(false);
  clearAppRuntime();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("frame probe reflow evidence", () => {
  it("reports per-frame row positions and active animation counts", async () => {
    begin("palette");
    await action("type:a", 1_500);
    const run = finish();

    expect(run.reflowTrace.length).toBeGreaterThan(0);
    const frame = run.reflowTrace.find((entry) => entry.activeAnimations > 0);
    expect(frame).toBeDefined();
    expect(frame?.rows[0]).toMatchObject({ key: "a", x: 0, y: 0, animations: 1 });
    expect(frame?.activeAnimations).toBe(2);
    const sampledKeys = run.reflowTrace.flatMap((entry) => entry.rows.map((row) => row.key));
    expect(new Set(sampledKeys)).toEqual(new Set(["a", "b"]));

    expect(run.steps.length).toBeGreaterThan(0);
    expect(run.steps[0]?.activeAnimations).toBe(2);
    expect(run.steps[0]?.rowAnimations).toEqual([1, 1]);
  });

  it("reports a bounded beat that settles rather than queueing", async () => {
    let running = 1;
    for (const row of document.querySelectorAll<HTMLElement>("[data-reflow-key]")) {
      Object.defineProperty(row, "getAnimations", {
        configurable: true,
        value: () => (running ? [animation] : []),
      });
    }

    begin("palette");
    await action("type:a", 1_500);
    running = 0;
    await action("type:b", 1_500);
    const run = finish();

    const peak = Math.max(...run.reflowTrace.map((frame) => frame.activeAnimations));
    expect(peak).toBe(2);
    expect(run.reflowTrace.at(-1)?.activeAnimations).toBe(0);
    expect(run.steps.at(-1)?.activeAnimations).toBe(0);
  });

  it("records animation, ghost, indicator and shield evidence per step and frame", async () => {
    const ghost = document.createElement("div");
    ghost.dataset.fileDragGhost = "";
    ghost.textContent = "Note.md";
    const indicator = document.createElement("div");
    indicator.dataset.testid = "bookmark-drop-indicator";
    const shield = document.createElement("div");
    shield.dataset.dragShield = "";
    document.body.append(ghost, indicator, shield);

    begin("palette");
    await action("type:a", 1_500);
    const run = finish();

    const step = run.steps[0]!;
    expect(step.animationRecords?.length).toBeGreaterThan(0);
    expect(step.animationRecords?.[0]).toMatchObject({
      kind: "waapi",
      playState: "running",
      durationMs: null,
    });
    expect(step.dragGhosts).toEqual([
      expect.objectContaining({
        kind: "file",
        textSample: "Note.md",
        box: { x: 0, y: 0, width: 600, height: 320 },
      }),
    ]);
    expect(step.dropIndicators).toEqual([
      expect.objectContaining({
        kind: "bookmark-drop",
        box: { x: 0, y: 0, width: 600, height: 320 },
      }),
    ]);
    expect(step.dragShield).toBe(true);
    expect(step.dragShieldBox).toEqual({ x: 0, y: 0, width: 600, height: 320 });

    const frame = run.reflowTrace[0]!;
    expect(frame.animationRecords?.length).toBeGreaterThan(0);
    expect(frame.dragGhosts?.[0]).toMatchObject({ kind: "file" });
    expect(frame.dropIndicators?.[0]).toMatchObject({ kind: "bookmark-drop" });
    expect(frame.dragShield).toMatchObject({ present: true });
    expect(run.motion?.animations.length).toBeGreaterThan(0);
    expect(run.motion?.dragGhosts[0]).toMatchObject({ kind: "file" });
    expect(run.motion?.dropIndicators[0]).toMatchObject({ kind: "bookmark-drop" });
    expect(run.motion?.dragShield.present).toBe(true);
  });

  it("probes bookmarks with bookmark row keys and WAAPI animation records", async () => {
    document.body.innerHTML = `
      <div data-bookmark-tree="true" data-view-type="bookmarks">
        <div data-bookmark-id="bk-a" data-bookmark-row="true" role="option" aria-label="Bookmark A">A</div>
        <div data-bookmark-id="bk-b" data-bookmark-row="true" role="option" aria-label="Bookmark B">B</div>
      </div>`;
    const firstRow = document.querySelector<HTMLElement>("[data-bookmark-id='bk-a']")!;
    const rowAnimation = {
      id: "bookmark-flip",
      playState: "running",
      effect: {
        target: firstRow,
        getComputedTiming: () => ({ duration: 160, iterations: 1 }),
      },
    } as unknown as Animation;
    Object.defineProperty(firstRow, "getAnimations", {
      configurable: true,
      value: () => [rowAnimation],
    });

    begin("bookmarks");
    await action("press:noop", 1_500);
    const run = finish();

    expect(run.surface).toBe("bookmarks");
    expect(run.steps[0]).toMatchObject({
      action: "press:noop",
      rowKeys: ["bk-a", "bk-b"],
      rowCount: 2,
    });
    expect(run.steps[0]?.animationRecords?.[0]).toMatchObject({
      name: "bookmark-flip",
      kind: "waapi",
      durationMs: 160,
    });
    const keys = run.reflowTrace.flatMap((frame) => frame.rows.map((row) => row.key));
    expect(new Set(keys)).toEqual(new Set(["bk-a", "bk-b"]));
    expect(
      run.reflowTrace.find((frame) => frame.rows[0]?.key === "bk-a")?.rows[0]
        ?.animations,
    ).toBe(1);
    expect(run.motion?.animations[0]).toMatchObject({ name: "bookmark-flip" });
  });

  it("probes recent rows using recent path keys", async () => {
    document.body.innerHTML = `
      <div data-view-type="recent-files">
        <ul>
          <li data-recent-path="notes/one.md" role="option">one.md</li>
          <li data-recent-path="notes/two.md" role="option">two.md</li>
        </ul>
      </div>`;

    begin("recent");
    await action("press:noop", 1_500);
    const run = finish();

    expect(run.steps[0]).toMatchObject({
      rowKeys: ["notes/one.md", "notes/two.md"],
      rowCount: 2,
    });
    const keys = run.reflowTrace.flatMap((frame) => frame.rows.map((row) => row.key));
    expect(new Set(keys)).toEqual(
      new Set(["notes/one.md", "notes/two.md"]),
    );
  });

  it("probes insert-menu rows using insert indices", async () => {
    document.body.innerHTML = `
      <div class="basalt-insert-menu" role="listbox">
        <div data-insert-index="0" role="option" aria-label="Text">Text</div>
        <div data-insert-index="1" role="option" aria-label="Heading">Heading</div>
      </div>`;

    begin("insert-menu");
    await action("press:noop", 1_500);
    const run = finish();

    expect(run.steps[0]).toMatchObject({
      rowKeys: ["0", "1"],
      rowCount: 2,
    });
  });

  it("probes the visible table-picker grid and ignores hidden grids", async () => {
    document.body.innerHTML = `
      <div class="prompt-grid" data-menu-grid style="display:none">
        <div class="prompt-grid-cell" role="option" aria-label="hidden"></div>
      </div>
      <div class="prompt-grid" data-menu-grid>
        <div class="prompt-grid-cell" role="option" aria-label="1x1"></div>
        <div class="prompt-grid-cell" role="option" aria-label="1x2"></div>
      </div>`;

    begin("table-picker");
    await action("press:noop", 1_500);
    const run = finish();

    expect(run.steps[0]).toMatchObject({
      rowKeys: ["1x1", "1x2"],
      rowCount: 2,
    });
  });

  it("probes the open dialog surface", async () => {
    document.body.innerHTML = `
      <div role="dialog" aria-label="Confirm" aria-modal="true">
        <div role="option" aria-label="OK">OK</div>
      </div>`;

    begin("dialog");
    await action("press:noop", 1_500);
    const run = finish();

    expect(run.surface).toBe("dialog");
    expect(run.steps[0]).toMatchObject({
      rowKeys: ["OK"],
      rowCount: 1,
    });
  });

  it("fails fast with an occluded-window error when hidden", async () => {
    setHidden(true);
    begin("palette");
    try {
      await expect(action("type:a", 2_000)).rejects.toThrow(
        /window is hidden or occluded/,
      );
    } finally {
      finish();
    }
  });
});
