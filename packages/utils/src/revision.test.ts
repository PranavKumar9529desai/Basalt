import { describe, expect, it, vi } from "vitest";
import { RevisionStore } from "./revision";

const flushMicrotasks = async () => { await Promise.resolve(); };

describe("RevisionStore", () => {
  it("starts every key at zero and advances monotonically", () => {
    const store = new RevisionStore(["tags", "tree"] as const);
    expect(store.revision("tags")).toBe(0);
    expect(store.revision("tree")).toBe(0);

    store.bump("tags");
    expect(store.revision("tags")).toBe(1);
    store.bump("tags", "tree");
    expect(store.revision("tags")).toBe(2);
    expect(store.revision("tree")).toBe(1);
  });

  it("coalesces a burst of bumps into one notification with the union of keys", async () => {
    const store = new RevisionStore(["tags", "tree"] as const);
    const seen: (readonly string[])[] = [];
    store.onDidChange((keys) => seen.push(keys));

    store.bump("tags");
    store.bump("tree");
    store.bump("tags", "tree");
    expect(seen).toEqual([]);

    await flushMicrotasks();
    expect(seen).toEqual([["tags", "tree"]]);
  });

  it("ignores keys outside the declared set", async () => {
    const store = new RevisionStore(["tags"] as const);
    const seen: (readonly string[])[] = [];
    store.onDidChange((keys) => seen.push(keys));

    store.bump("unknown" as "tags");
    await flushMicrotasks();

    expect(seen).toEqual([]);
    expect(store.snapshot()).toEqual({ tags: 0 });
  });

  it("keeps the snapshot reference stable until the next bump", () => {
    const store = new RevisionStore(["tags", "tree"] as const);
    const first = store.snapshot();
    expect(store.snapshot()).toBe(first);

    store.bump("tags");
    const second = store.snapshot();
    expect(second).not.toBe(first);
    expect(second).toEqual({ tags: 1, tree: 0 });
  });

  it("reset zeroes revisions and notifies every key", async () => {
    const store = new RevisionStore(["tags", "tree"] as const);
    store.bump("tags");
    await flushMicrotasks();

    const seen: (readonly string[])[] = [];
    store.onDidChange((keys) => seen.push(keys));
    store.reset();
    await flushMicrotasks();

    expect(store.revision("tags")).toBe(0);
    expect(seen).toEqual([["tags", "tree"]]);
  });

  it("stops notifying after dispose", async () => {
    const store = new RevisionStore(["tags"] as const);
    const listener = vi.fn();
    store.onDidChange(listener);
    store.dispose();

    store.bump("tags");
    store.reset();
    await flushMicrotasks();

    expect(listener).not.toHaveBeenCalled();
  });
});
