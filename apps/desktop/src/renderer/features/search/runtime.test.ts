import type { DirectTransport } from "@workspace/platform";
import { describe, expect, it, vi } from "vitest";

import type { FileMatch, FileResult } from "./types";
import {
  activateSearchRuntime,
  searchRuntimeDescriptor,
  type SearchControllerDeps,
} from "./runtime";

const contentMatch = (path: string): FileMatch => ({
  path,
  title: path,
  leafKind: null,
  score: 1,
  matches: [
    {
      lineNumber: 1,
      text: "needle",
      highlights: [],
      contextBefore: [],
      contextAfter: [],
    },
  ],
});

const fileResult = (path: string): FileResult => ({
  path,
  title: path,
  score: 1,
  indices: [],
  leafKind: null,
});

function setup() {
  const transport = {} as DirectTransport;
  const searchContent = vi.fn(async () => ({
    files: [contentMatch("a.md")],
    totalHits: 3,
  }));
  const searchFiles = vi.fn(async () => [fileResult("b.md")]);
  const getTransport = vi.fn(() => transport);
  const deps: SearchControllerDeps = {
    getTransport,
    searchContent,
    searchFiles,
    openFileForPreview: vi.fn(async () => "preview"),
  };
  return { transport, searchContent, searchFiles, getTransport, deps };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe("search runtime activation", () => {
  it("exposes consistent metadata and wires injected channels", async () => {
    expect(searchRuntimeDescriptor.id).toBe("search");
    expect(searchRuntimeDescriptor.name).toBe("search");
    expect(searchRuntimeDescriptor.activate).toBe(activateSearchRuntime);

    const fake = setup();
    const runtime = activateSearchRuntime(fake.deps);
    expect(runtime.id).toBe("search");
    expect(runtime.name).toBe("search");
    const { controller } = runtime;

    controller.getState().openSearch();
    expect(controller.getState().isSearchOpen).toBe(true);
    controller.getState().setSearchQuery("needle");
    await controller.getState().runSearch("needle");

    expect(fake.searchContent).toHaveBeenLastCalledWith(
      "needle",
      20,
      {},
      fake.transport,
      "overlay",
    );
    expect(controller.getState().searchResults).toEqual([contentMatch("a.md")]);
    expect(controller.getState().searchTotalHits).toBe(3);
    expect(controller.getState().isSearchLoading).toBe(false);

    await controller.getState().runDockSearch("needle");
    expect(fake.searchContent).toHaveBeenLastCalledWith(
      "needle",
      100,
      {},
      fake.transport,
      "dock",
    );
    expect(controller.getState().dockSearchResults).toEqual([
      contentMatch("a.md"),
    ]);

    controller.getState().openSwitcher();
    await flushMicrotasks();
    await controller.getState().runSwitcher("");
    expect(fake.searchFiles).toHaveBeenLastCalledWith(
      "",
      20,
      fake.transport,
    );
    expect(controller.getState().switcherResults).toEqual([fileResult("b.md")]);
    runtime.dispose();
  });

  it("reset drops in-flight results and clear restores vault-scoped state", async () => {
    const fake = setup();
    let resolve!: (value: { files: FileMatch[]; totalHits: number }) => void;
    fake.searchContent.mockReturnValueOnce(
      new Promise((res) => {
        resolve = res;
      }),
    );
    const runtime = activateSearchRuntime(fake.deps);
    const { controller } = runtime;
    controller.getState().openSearch();
    const pending = controller.getState().runSearch("old");
    runtime.reset();
    resolve({ files: [contentMatch("old.md")], totalHits: 1 });
    await pending;

    expect(controller.getState().isSearchOpen).toBe(false);
    expect(controller.getState().searchResults).toEqual([]);
    expect(controller.getState().searchTotalHits).toBe(0);
    runtime.dispose();
  });

  it("dispose fences further mutations and subscriptions", () => {
    const fake = setup();
    const runtime = activateSearchRuntime(fake.deps);
    const listener = vi.fn();
    const off = runtime.controller.subscribe(listener);
    runtime.controller.getState().openSearch();
    listener.mockClear();

    runtime.dispose();
    runtime.dispose();
    off();
    runtime.controller.setState({ isSearchOpen: true });
    runtime.controller.getState().openSearch();
    expect(listener).not.toHaveBeenCalled();
    expect(runtime.controller.subscribe(listener)).toBeTypeOf("function");
  });
});
