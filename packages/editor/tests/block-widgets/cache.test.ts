import { describe, expect, it } from "vitest";
import { createBoundedCache } from "../../src/block-widgets/cache";

describe("createBoundedCache", () => {
  it("evicts the oldest entry and advances its version on clear", () => {
    const cache = createBoundedCache<number>(2);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);

    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBe(2);
    expect(cache.get("c")).toBe(3);
    expect(cache.size).toBe(2);

    const version = cache.version;
    cache.clear();

    expect(cache.size).toBe(0);
    expect(cache.version).toBe(version + 1);
  });
});
