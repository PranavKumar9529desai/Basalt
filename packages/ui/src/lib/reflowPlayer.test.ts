import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reflowTiming, ReflowPlayer } from "./reflowPlayer";

interface RecordedAnimation {
  element: HTMLElement;
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
  animation: Animation;
}

let recorded: RecordedAnimation[];

function fakeAnimation(): Animation {
  let resolveFinished: () => void = () => {};
  const finished = new Promise<void>((resolve) => {
    resolveFinished = resolve;
  });
  return {
    finished,
    cancel: vi.fn(),
    finish: () => resolveFinished(),
  } as unknown as Animation;
}

function rect(
  left: number,
  top: number,
  width = 40,
  height = 20,
): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

function setup(ids: readonly string[]) {
  const container = document.createElement("div");
  const elements = new Map<string, HTMLElement>();
  for (const id of ids) {
    const element = document.createElement("div");
    element.dataset.key = id;
    container.appendChild(element);
    elements.set(id, element);
  }
  document.body.appendChild(container);
  return { container, elements };
}

beforeEach(() => {
  recorded = [];
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    writable: true,
    value(this: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
      const animation = fakeAnimation();
      recorded.push({ element: this as HTMLElement, frames, options, animation });
      return animation;
    },
  });
});

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.style.removeProperty("--sat-motion-reflow");
  document.documentElement.style.removeProperty("--sat-motion-ease-out");
  vi.restoreAllMocks();
});

describe("ReflowPlayer", () => {
  it("gates on the value of an ordered key sequence", () => {
    const player = new ReflowPlayer(false);
    expect(player.keysChanged(["a", "b"], ["a", "b"])).toBe(false);
    expect(player.keysChanged(["a", "b"], ["b", "a"])).toBe(true);
    expect(player.keysChanged(["a", "b"], ["a"])).toBe(true);
    expect(player.keysChanged([], [])).toBe(false);
  });

  it("measures in content space in one batched read pass", () => {
    const { container, elements } = setup(["a", "b", "hidden"]);
    Object.defineProperty(container, "scrollLeft", { value: 30, configurable: true });
    Object.defineProperty(container, "scrollTop", { value: 10, configurable: true });
    const containerRect = vi
      .spyOn(container, "getBoundingClientRect")
      .mockReturnValue(rect(100, 50, 500, 100));
    const rectSpy = vi.spyOn(elements.get("a")!, "getBoundingClientRect").mockReturnValue(rect(130, 60));
    vi.spyOn(elements.get("b")!, "getBoundingClientRect").mockReturnValue(rect(230, 100, 50, 30));
    vi.spyOn(elements.get("hidden")!, "getBoundingClientRect").mockReturnValue(rect(0, 0, 0, 0));

    const player = new ReflowPlayer(false);
    const measurement = player.measure(container, elements, ["a", "b", "hidden"]);

    expect([...measurement.rects.keys()]).toEqual(["a", "b"]);
    expect(measurement.rects.get("a")).toEqual({
      id: "a",
      x: 0,
      y: 0,
      width: 40,
      height: 20,
    });
    expect(measurement.rects.get("b")).toEqual({
      id: "b",
      x: 100,
      y: 40,
      width: 50,
      height: 30,
    });
    expect(measurement.edgeX).toBe(500);
    expect(containerRect).toHaveBeenCalledTimes(1);
    expect(rectSpy).toHaveBeenCalledTimes(1);
  });

  it("plays compositor-friendly keyframes for both axes and for fades", () => {
    const { elements } = setup(["a", "b"]);
    new ReflowPlayer(false).play([
      { element: elements.get("a")!, dx: 12, dy: -6 },
      { element: elements.get("b")!, opacity: [0, 1] },
    ]);

    expect(recorded[0].frames).toEqual([
      { transform: "translate(12px, -6px)" },
      { transform: "translate(0px, 0px)" },
    ]);
    expect(recorded[1].frames).toEqual([{ opacity: 0 }, { opacity: 1 }]);
  });

  it("keeps the horizontal-only keyframes an existing consumer relies on", () => {
    const { elements } = setup(["a"]);
    new ReflowPlayer(false).play([{ element: elements.get("a")!, dx: -100 }]);

    expect(recorded[0].frames).toEqual([
      { transform: "translateX(-100px)" },
      { transform: "translateX(0px)" },
    ]);
  });

  it("uses the independent translate property when a caller asks for it", () => {
    const { elements } = setup(["a"]);
    new ReflowPlayer(false).play([
      { element: elements.get("a")!, dx: 12, dy: -6, independentTranslate: true },
    ]);

    expect(recorded[0].frames).toEqual([
      { translate: "12px -6px" },
      { translate: "0px 0px" },
    ]);
  });

  it("reads the motion tokens once per beat", () => {
    const { elements } = setup(["a"]);
    document.documentElement.style.setProperty("--sat-motion-reflow", "90ms");
    document.documentElement.style.setProperty("--sat-motion-ease-out", "linear");

    new ReflowPlayer(false).play([{ element: elements.get("a")!, dx: 5 }]);

    expect(recorded[0].options).toEqual({
      duration: 90,
      easing: "linear",
      fill: "forwards",
    });
  });

  it("retargets from current visual positions and clears in-flight motion", async () => {
    const { container, elements } = setup(["a"]);
    const element = elements.get("a")!;
    vi.spyOn(container, "getBoundingClientRect").mockReturnValue(rect(0, 0, 200, 60));
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(rect(100, 20));
    const cleanup = vi.fn();
    const player = new ReflowPlayer(false);
    player.play([{ element, dx: 100, dy: 20, cleanup }]);
    expect(player.active).toBe(1);

    const source = player.retarget(container, elements, ["a"]);

    expect(source.rects.get("a")).toMatchObject({ x: 100, y: 20 });
    expect(player.active).toBe(0);
    expect(recorded[0].animation.cancel).toHaveBeenCalledOnce();
    await Promise.resolve();
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("cleans up when an animation finishes and when the player is disposed", async () => {
    const { elements } = setup(["a"]);
    const element = elements.get("a")!;
    const finished = vi.fn();
    const disposed = vi.fn();
    const player = new ReflowPlayer(false);
    player.play([{ element, dx: 10, cleanup: finished }]);
    player.play([{ element, dx: 10, cleanup: disposed }], { cancel: false });

    await (recorded[0].animation as Animation & { finish(): void }).finish();
    await Promise.resolve();
    expect(finished).toHaveBeenCalledOnce();
    expect(player.active).toBe(1);

    player.dispose();
    expect(disposed).toHaveBeenCalledOnce();
    expect(player.active).toBe(0);
  });

  it("cancels in-flight motion when reduced motion takes effect", () => {
    const { elements } = setup(["a"]);
    const element = elements.get("a")!;
    const cleanup = vi.fn();
    const player = new ReflowPlayer(false);
    player.play([{ element, dx: 10, cleanup }]);

    player.setReducedMotion(true);
    player.play([{ element, dx: 10 }]);

    expect(player.active).toBe(0);
    expect(cleanup).toHaveBeenCalledOnce();
    expect(recorded).toHaveLength(1);
  });

  it("does nothing for missing or zero-size rows", () => {
    const { container, elements } = setup(["a"]);
    vi.spyOn(container, "getBoundingClientRect").mockReturnValue(rect(0, 0, 200, 60));
    vi.spyOn(elements.get("a")!, "getBoundingClientRect").mockReturnValue(rect(0, 0, 0, 0));
    const player = new ReflowPlayer(false);

    const measurement = player.measure(container, elements, ["a", "missing"]);

    expect(measurement.rects.size).toBe(0);
    player.play([{ element: elements.get("a")!, dx: 10, dy: 10 }]);
    expect(recorded).toHaveLength(1);
  });

  it("never animates a beat with no steps", () => {
    new ReflowPlayer(false).play([]);
    expect(recorded).toEqual([]);
  });

  describe("motion timing tokens", () => {
    it("reads the minified seconds spelling as the documented 140 ms beat", () => {
      document.documentElement.style.setProperty("--sat-motion-reflow", ".14s");
      document.documentElement.style.setProperty(
        "--sat-motion-ease-out",
        "cubic-bezier(0.2, 0, 0, 1)",
      );

      expect(reflowTiming()).toEqual({
        duration: 140,
        easing: "cubic-bezier(0.2, 0, 0, 1)",
      });
    });

    it("reads a leading-zero seconds spelling at the same duration as milliseconds", () => {
      document.documentElement.style.setProperty("--sat-motion-reflow", "140ms");
      const milliseconds = reflowTiming().duration;
      document.documentElement.style.setProperty("--sat-motion-reflow", "0.14s");

      expect(milliseconds).toBe(140);
      expect(reflowTiming().duration).toBe(milliseconds);
    });

    it.each(["90", "0.14"])(
      "rejects the unitless token %j and falls back to the 140 ms beat",
      (token) => {
        document.documentElement.style.setProperty("--sat-motion-reflow", token);

        expect(reflowTiming().duration).toBe(140);
      },
    );

    it("requests the 140 ms beat downstream when the token is minified to seconds", () => {
      const { elements } = setup(["a"]);
      document.documentElement.style.setProperty("--sat-motion-reflow", ".14s");

      new ReflowPlayer(false).play([{ element: elements.get("a")!, dx: 5 }]);

      expect(recorded[0].options.duration).toBe(140);
    });

    it.each(["not-a-time", "NaN", "Infinity", "1e999ms", "140 attempted"])(
      "falls back to the 140 ms beat for a malformed token %j",
      (token) => {
        document.documentElement.style.setProperty("--sat-motion-reflow", token);

        expect(reflowTiming().duration).toBe(140);
      },
    );
  });
});
