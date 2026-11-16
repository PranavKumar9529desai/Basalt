import { describe, expect, it, vi } from "vitest";
import { ConvergingQueries } from "./converging";

describe("ConvergingQueries", () => {
  it("returns the first read when the revision is stable", async () => {
    const queries = new ConvergingQueries();
    const load = vi.fn(async () => ["a"]);

    const result = await queries.fetch({ key: "tags", revision: () => 3, load });

    expect(result).toEqual({ value: ["a"], revision: 3 });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("reloads once when the revision moves during the load", async () => {
    const queries = new ConvergingQueries();
    let revision = 1;
    const load = vi.fn(async () => {
      const seen = revision;
      revision += 1;
      return [`r${seen}`];
    });

    const result = await queries.fetch({ key: "tags", revision: () => revision, load });

    expect(load).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ value: ["r2"], revision: 3 });
  });

  it("stops after maxRounds when data keeps moving", async () => {
    const queries = new ConvergingQueries({ maxRounds: 3 });
    let revision = 0;
    const load = vi.fn(async () => {
      revision += 1;
      return revision;
    });

    const result = await queries.fetch({ key: "tags", revision: () => revision, load });

    expect(load).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ value: 3, revision: 3 });
  });

  it("returns null when cancelled mid-flight", async () => {
    const queries = new ConvergingQueries();
    let cancelled = false;
    const load = vi.fn(async () => {
      cancelled = true;
      return "value";
    });

    const result = await queries.fetch({
      key: "tags",
      revision: () => 0,
      load,
      isCancelled: () => cancelled,
    });

    expect(result).toBeNull();
  });

  it("returns null after dispose", async () => {
    const queries = new ConvergingQueries();
    queries.dispose();

    const result = await queries.fetch({
      key: "tags",
      revision: () => 0,
      load: async () => "value",
    });

    expect(result).toBeNull();
  });
});
