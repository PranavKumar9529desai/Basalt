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

const animation = { playState: "running" } as Animation;

beforeEach(() => {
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
});
