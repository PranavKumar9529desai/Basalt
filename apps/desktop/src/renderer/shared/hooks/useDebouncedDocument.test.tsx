import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

import {
  ViewServicesProvider,
  useDebouncedDocument,
  type ViewServices,
} from "@workspace/views";

/**
 * The `useDebouncedDocument` policy, tested across its own seam: the leaf
 * supplies serialize/persist callbacks; the hook owns load/dirty/debounce/
 * flush invariants. The tests assert the policy, never internals.
 */

const makeServices = (): ViewServices => {
  const markTabDirty = vi.fn();
  const services: ViewServices = {
    markTabDirty,
    openNote: vi.fn(),
    findLinkTarget: () => undefined,
    revealFolder: () => {},
    getOpenTabIds: () => new Set(),
    getOpenTabPaths: () => new Set(),
    getTabInfo: () => null,
    onTabStructureChanged: () => () => {},
    persistGraphState: () => {},
    getGraphState: () => undefined,
    activeNote: null,
    vaultPath: null,
    openPinned: () => "",
    renameNote: async () => ({ ok: true, path: "n.md" }),
  };
  return services;
};

const wrapper =
  (services: ViewServices) =>
  ({ children }: { children: ReactNode }) => (
    <ViewServicesProvider services={services}>{children}</ViewServicesProvider>
  );

const TAB = { id: "tab-1", path: "notes/n.md", title: "n" };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useDebouncedDocument", () => {
  it("never saves before the first load resolves", async () => {
    const services = makeServices();
    const persist = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(
      () =>
        useDebouncedDocument({
          tab: TAB,
          serialize: () => ({ board: [] }),
          persist,
        }),
      { wrapper: wrapper(services) },
    );

    act(() => result.current.triggerSave());
    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(persist).not.toHaveBeenCalled();
    expect(services.markTabDirty).not.toHaveBeenCalled();
  });

  it("debounces: repeated triggerSave coalesces into one persist", async () => {
    const services = makeServices();
    const persist = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(
      () =>
        useDebouncedDocument({
          tab: TAB,
          debounceMs: 450,
          serialize: () => ({ board: [] }),
          persist,
        }),
      { wrapper: wrapper(services) },
    );

    act(() => result.current.markLoaded(TAB.path));
    act(() => {
      result.current.triggerSave();
      result.current.triggerSave();
      result.current.triggerSave();
    });
    // A mutation before the window elapses resets the trailing edge.
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    act(() => result.current.triggerSave());
    await act(async () => {
      vi.advanceTimersByTime(450);
    });

    expect(persist).toHaveBeenCalledTimes(1);
    // The dirty dot flips on edit (true), then the save clears it (false).
    expect(services.markTabDirty).toHaveBeenCalledWith("tab-1", true);
    expect(services.markTabDirty).toHaveBeenLastCalledWith("tab-1", false);
  });

  it("clears the dirty flag after a successful save", async () => {
    const services = makeServices();
    const persist = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(
      () =>
        useDebouncedDocument({
          tab: TAB,
          serialize: () => ({ board: [] }),
          persist,
        }),
      { wrapper: wrapper(services) },
    );

    act(() => result.current.markLoaded(TAB.path));
    act(() => result.current.triggerSave());
    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(services.markTabDirty).toHaveBeenLastCalledWith("tab-1", false);
  });

  it("flushes on unmount only when loaded AND dirty", async () => {
    const services = makeServices();
    const persist = vi.fn().mockResolvedValue(undefined);
    const { result, unmount } = renderHook(
      () =>
        useDebouncedDocument({
          tab: TAB,
          serialize: () => ({ board: ["dirty"] }),
          persist,
        }),
      { wrapper: wrapper(services) },
    );

    // Clean loaded tab closes without touching the disk.
    act(() => result.current.markLoaded(TAB.path));
    act(() => unmount());
    expect(persist).not.toHaveBeenCalled();

    // Loaded + dirty flushes the freshest serialized state.
    const { result: dirty, unmount: unmountDirty } = renderHook(
      () =>
        useDebouncedDocument({
          tab: TAB,
          serialize: () => ({ board: ["dirty"] }),
          persist,
        }),
      { wrapper: wrapper(services) },
    );
    act(() => dirty.current.markLoaded(TAB.path));
    act(() => dirty.current.triggerSave());
    act(() => unmountDirty());

    expect(persist).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledWith({ board: ["dirty"] });
    // Unload flush clears the tab dot too.
    expect(services.markTabDirty).toHaveBeenLastCalledWith("tab-1", false);
  });

  it("never flushes an unloaded tab", async () => {
    const services = makeServices();
    const persist = vi.fn().mockResolvedValue(undefined);
    const { result, unmount } = renderHook(
      () =>
        useDebouncedDocument({
          tab: TAB,
          serialize: () => ({ board: ["never-loaded"] }),
          persist,
        }),
      { wrapper: wrapper(services) },
    );

    // triggerSave before load is a no-op; unmount must not write a fallback.
    act(() => result.current.triggerSave());
    act(() => unmount());
    expect(persist).not.toHaveBeenCalled();
  });

  it("flush on unmount happens even with a pending debounce (no lost edits)", async () => {
    const services = makeServices();
    const persist = vi.fn().mockResolvedValue(undefined);
    const { result, unmount } = renderHook(
      () =>
        useDebouncedDocument({
          tab: TAB,
          debounceMs: 400,
          serialize: () => ({ board: ["pending"] }),
          persist,
        }),
      { wrapper: wrapper(services) },
    );

    act(() => result.current.markLoaded(TAB.path));
    act(() => result.current.triggerSave());
    // Unmount before the debounce fires — flush must still persist.
    act(() => unmount());

    expect(persist).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledWith({ board: ["pending"] });
  });

  it("repoint flushes the outgoing document to ITS path, never the incoming one", async () => {
    // History back/forward and renames repoint the tab in place. The cleanup
    // closure sees the NEW path in its refs but still holds the OLD payload —
    // persisting through the incoming path's closure writes one document's
    // bytes over another document's file.
    const services = makeServices();
    const writes: Array<{ path: string; doc: { doc: string } }> = [];
    const { result, rerender, unmount } = renderHook(
      ({ tab }: { tab: typeof TAB }) =>
        useDebouncedDocument({
          tab,
          debounceMs: 400,
          serialize: () => ({ doc: tab.path }),
          persist: async (doc) => {
            writes.push({ path: tab.path, doc: doc as { doc: string } });
          },
        }),
      { wrapper: wrapper(services), initialProps: { tab: TAB } },
    );

    act(() => result.current.markLoaded(TAB.path));
    act(() => result.current.triggerSave());

    // Repoint before the autosave window elapses.
    act(() => {
      rerender({ tab: { ...TAB, path: "notes/other.md" } });
    });

    expect(writes).toEqual([
      { path: TAB.path, doc: { doc: "notes/n.md" } },
    ]);

    // The incoming document loads and, once clean, unmount writes nothing.
    act(() => result.current.markLoaded("notes/other.md"));
    act(() => unmount());
    expect(writes).toHaveLength(1);
  });
});
