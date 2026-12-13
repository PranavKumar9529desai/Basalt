import { afterEach, describe, expect, it, vi } from "vitest";
import { EventBus } from "./EventBus";
import type { ThemeBundlePayload } from "./types";

const themePayload = (): ThemeBundlePayload => ({
  compiledCss: "css",
  enabledSnippets: [],
  customTheme: null,
  mtimes: {},
});

describe("EventBus", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("delivers payloads to subscribers until they unsubscribe", () => {
    const bus = new EventBus();
    const seen: ThemeBundlePayload[] = [];
    const off = bus.on("theme:bundle-updated", (payload) => seen.push(payload));

    bus.emit("theme:bundle-updated", themePayload());
    off();
    bus.emit("theme:bundle-updated", themePayload());

    expect(seen).toEqual([themePayload()]);
    expect(bus.listenerCount("theme:bundle-updated")).toBe(0);
  });

  it("fires a once listener exactly once", () => {
    const bus = new EventBus();
    let calls = 0;
    bus.once("app:focus", () => {
      calls += 1;
    });

    bus.emit("app:focus");
    bus.emit("app:focus");

    expect(calls).toBe(1);
    expect(bus.listenerCount()).toBe(0);
  });

  it("isolates a throwing listener from the rest", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const bus = new EventBus();
    const seen: string[] = [];
    bus.on("app:focus", () => {
      throw new Error("boom");
    });
    bus.on("app:focus", () => {
      seen.push("ok");
    });

    bus.emit("app:focus");

    expect(seen).toEqual(["ok"]);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("clears one topic or every topic", () => {
    const bus = new EventBus();
    const seen: string[] = [];
    bus.on("app:focus", () => seen.push("focus"));
    bus.on("theme:bundle-updated", () => seen.push("theme"));

    bus.clear("app:focus");
    bus.emit("app:focus");
    bus.emit("theme:bundle-updated", themePayload());
    expect(seen).toEqual(["theme"]);

    bus.clear();
    bus.emit("theme:bundle-updated", themePayload());
    expect(seen).toEqual(["theme"]);
    expect(bus.listenerCount()).toBe(0);
  });
});
