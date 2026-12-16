import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  DocumentConflictError,
  isDocumentConflictError,
  useDebouncedDocument,
  type DocumentCasExpectation,
} from "../hooks/useDebouncedDocument";
import { WorkingCopyRegistry } from "../registry/workingCopyRegistry";
import { installViewServices } from "../services/viewServicesStore";
import type { FileChangeBatch, ViewServices } from "../types/services";

describe("useDebouncedDocument", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not save before document is marked loaded", () => {
    const persist = vi.fn().mockResolvedValue(undefined);
    const serialize = vi.fn().mockReturnValue({ text: "hello" });

    const { result } = renderHook(() =>
      useDebouncedDocument({
        tab: { id: "tab-1", path: "/test.md", title: "test" },
        debounceMs: 50,
        serialize,
        persist,
      }),
    );

    expect(result.current.isLoaded).toBe(false);

    act(() => {
      result.current.triggerSave();
    });

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(persist).not.toHaveBeenCalled();
  });

  it("saves after being marked loaded and debounced", () => {
    const persist = vi.fn().mockResolvedValue(undefined);
    const serialize = vi.fn().mockReturnValue({ text: "saved" });

    const { result } = renderHook(() =>
      useDebouncedDocument({
        tab: { id: "tab-1", path: "/test.md", title: "test" },
        debounceMs: 50,
        serialize,
        persist,
      }),
    );

    act(() => {
      result.current.markLoaded("/test.md");
    });

    expect(result.current.isLoaded).toBe(true);

    act(() => {
      result.current.triggerSave();
    });

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(persist).toHaveBeenCalledWith(
      { text: "saved" },
      { expectedRev: undefined, force: false },
    );
  });

  it("discard cancels the queued save and suppresses the unmount flush", () => {
    const persist = vi.fn().mockResolvedValue(undefined);
    const serialize = vi.fn().mockReturnValue({ text: "doomed" });

    const { result, unmount } = renderHook(() =>
      useDebouncedDocument({
        tab: { id: "tab-fixture", path: "/tmp/fixture.canvas", title: "fixture" },
        debounceMs: 50,
        serialize,
        persist,
      }),
    );

    act(() => {
      result.current.markLoaded("/tmp/fixture.canvas");
    });
    act(() => {
      result.current.triggerSave();
    });
    act(() => {
      result.current.discard();
    });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(persist).not.toHaveBeenCalled();

    unmount();
    expect(persist).not.toHaveBeenCalled();
  });

  it("a dirty working copy still flushes on unmount when not discarded", () => {
    const persist = vi.fn().mockResolvedValue(undefined);
    const serialize = vi.fn().mockReturnValue({ text: "keep me" });

    const { result, unmount } = renderHook(() =>
      useDebouncedDocument({
        tab: { id: "tab-real", path: "notes/real.canvas", title: "real" },
        debounceMs: 50,
        serialize,
        persist,
      }),
    );

    act(() => {
      result.current.markLoaded("notes/real.canvas");
    });
    act(() => {
      result.current.triggerSave();
    });

    unmount();
    expect(persist).toHaveBeenCalledWith(
      { text: "keep me" },
      { expectedRev: undefined, force: false },
    );
  });

  it("registry discardPath reaches a dirty debounced copy and clears its dirty flag", () => {
    const workingCopies = new WorkingCopyRegistry();
    installViewServices({
      workingCopies,
      markTabDirty: vi.fn(),
    } as unknown as ViewServices);
    const persist = vi.fn().mockResolvedValue(undefined);
    const serialize = vi.fn().mockReturnValue({ text: "delete me" });
    const path = "/tmp/repo-fixture.kanban";

    const { result, unmount } = renderHook(() =>
      useDebouncedDocument({
        tab: { id: "tab-bench", path, title: "bench" },
        debounceMs: 50,
        serialize,
        persist,
      }),
    );

    act(() => {
      result.current.markLoaded(path);
    });
    act(() => {
      result.current.triggerSave();
    });
    expect(workingCopies.isDirty(path)).toBe(true);

    act(() => {
      expect(workingCopies.discardPath(path)).toBe(1);
    });
    expect(workingCopies.isDirty(path)).toBe(false);

    act(() => {
      vi.advanceTimersByTime(100);
    });
    unmount();
    expect(persist).not.toHaveBeenCalled();
  });
});

describe("useDebouncedDocument external-change contract (ADR-0140/44)", () => {
  const PATH = "notes/board.kanban";
  type Doc = { text: string };

  let handler: ((batch: FileChangeBatch) => void) | null = null;
  let showNotice: ReturnType<typeof vi.fn>;

  function batchFor(path: string, kind: FileChangeBatch["changes"][number]["kind"] = "modified"): FileChangeBatch {
    return {
      paths: new Set([path]),
      changes: [{ path, kind, needsTreeRefresh: false }],
      needsTreeRefresh: false,
    };
  }

  async function flushMicrotasks() {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  async function fireExternal(batch: FileChangeBatch) {
    const h = handler;
    if (!h) throw new Error("onFileChanged handler was not registered");
    await act(async () => {
      h(batch);
    });
    await flushMicrotasks();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    handler = null;
    showNotice = vi.fn();
    installViewServices({
      markTabDirty: vi.fn(),
      showNotice,
      onFileChanged: (h: (batch: FileChangeBatch) => void) => {
        handler = h;
        return () => {
          handler = null;
        };
      },
    } as unknown as ViewServices);
  });

  afterEach(() => {
    installViewServices(null);
    vi.useRealTimers();
  });

  function setupGuarded() {
    let payload: Doc = { text: "v1" };
    let disk: Doc = { text: "v1" };
    const persist = vi.fn().mockResolvedValue(undefined);
    const holder: { markLoaded?: (path: string, doc?: Doc) => void } = {};
    const onExternalReload = vi.fn(async () => {
      payload = disk;
      holder.markLoaded?.(PATH, disk);
    });
    const readDisk = vi.fn(async () => disk);
    const rendered = renderHook(() =>
      useDebouncedDocument<Doc>({
        tab: { id: "tab-ext", path: PATH, title: "board" },
        debounceMs: 50,
        serialize: () => payload,
        persist,
        readDisk,
        onExternalReload,
      }),
    );
    holder.markLoaded = rendered.result.current.markLoaded;
    return {
      ...rendered,
      persist,
      onExternalReload,
      readDisk,
      setDisk: (doc: Doc) => {
        disk = doc;
      },
      setPayload: (doc: Doc) => {
        payload = doc;
      },
    };
  }

  it("reloads a clean leaf on external edit and ignores an own-save echo", async () => {
    const { result, onExternalReload, setDisk } = setupGuarded();
    act(() => result.current.markLoaded(PATH, { text: "v1" }));

    await fireExternal(batchFor(PATH));
    expect(onExternalReload).not.toHaveBeenCalled();

    setDisk({ text: "v2" });
    await fireExternal(batchFor(PATH));
    expect(onExternalReload).toHaveBeenCalledTimes(1);
    expect(result.current.hasConflict).toBe(false);

    // Events for other paths leave the reload callback untouched.
    await fireExternal(batchFor("notes/other.kanban"));
    expect(onExternalReload).toHaveBeenCalledTimes(1);
  });

  it("dirty leaf + external edit cancels the pending save and surfaces conflict", async () => {
    const { result, persist, setDisk } = setupGuarded();
    act(() => result.current.markLoaded(PATH, { text: "v1" }));
    act(() => result.current.triggerSave());
    setDisk({ text: "v2" });

    await fireExternal(batchFor(PATH));
    expect(result.current.hasConflict).toBe(true);
    expect(showNotice).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    await flushMicrotasks();
    expect(persist).not.toHaveBeenCalled();
  });

  it("rejects a stale saveNow with the coded conflict and keeps edits for keep-mine", async () => {
    const { result, persist, setDisk } = setupGuarded();
    act(() => result.current.markLoaded(PATH, { text: "v1" }));
    act(() => result.current.triggerSave());
    setDisk({ text: "v2" });
    await fireExternal(batchFor(PATH));

    await expect(result.current.saveNow()).rejects.toBeInstanceOf(
      DocumentConflictError,
    );
    await expect(result.current.saveNow()).rejects.toMatchObject({
      code: "conflict",
    });
    expect(persist).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.resolveConflictKeepMine();
    });
    expect(persist).toHaveBeenCalledTimes(1);
    expect(result.current.hasConflict).toBe(false);
  });

  /**
   * Guarded setup whose persist simulates the Rust CAS: it compares the
   * expectation the hook sends against the fake disk revision and rejects
   * with the coded conflict on mismatch, exactly as the write path does.
   */
  function setupCasGuarded() {
    let payload: Doc = { text: "v1" };
    let disk: Doc = { text: "v1" };
    let diskRev: string | null = "r1";
    let revCounter = 1;
    const persist = vi.fn(
      async (doc: Doc, cas: DocumentCasExpectation): Promise<string> => {
        if (!cas.force && cas.expectedRev !== diskRev) {
          throw Object.assign(new Error("stale write"), { code: "conflict" });
        }
        disk = doc;
        diskRev = `r${++revCounter}`;
        return diskRev;
      },
    );
    const holder: { markLoaded?: (path: string, doc?: Doc, rev?: string | null) => void } = {};
    const onExternalReload = vi.fn(async () => {
      payload = disk;
      holder.markLoaded?.(PATH, disk, diskRev);
    });
    const readDisk = vi.fn(async () => disk);
    const rendered = renderHook(() =>
      useDebouncedDocument<Doc>({
        tab: { id: "tab-cas", path: PATH, title: "board" },
        debounceMs: 50,
        serialize: () => payload,
        persist,
        readDisk,
        onExternalReload,
      }),
    );
    holder.markLoaded = rendered.result.current.markLoaded;
    return {
      ...rendered,
      persist,
      getDisk: () => disk,
      setDisk: (doc: Doc, rev: string | null) => {
        disk = doc;
        diskRev = rev;
      },
      setPayload: (doc: Doc) => {
        payload = doc;
      },
    };
  }

  it("debounced save carries the baseline rev; a moved disk rev surfaces conflict even without an event", async () => {
    const { result, persist, getDisk, setDisk, setPayload } = setupCasGuarded();
    act(() => result.current.markLoaded(PATH, { text: "v1" }, "r1"));
    setPayload({ text: "mine" });
    // External write lands between load and persist — no event fired, so
    // only the persist-time CAS can catch it.
    setDisk({ text: "v2" }, "rX");
    act(() => result.current.triggerSave());

    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    await flushMicrotasks();
    expect(persist).toHaveBeenCalledWith(
      { text: "mine" },
      { expectedRev: "r1", force: false },
    );
    expect(result.current.hasConflict).toBe(true);
    // The coded persist failure leaves the external bytes untouched.
    expect(getDisk()).toEqual({ text: "v2" });
  });

  it("null baseline sends explicit expected-absent and conflicts when the file appeared", async () => {
    const { result, persist, getDisk, setDisk } = setupCasGuarded();
    // Loaded without a captured revision (unknown baseline).
    act(() => result.current.markLoaded(PATH, { text: "v1" }));
    setDisk({ text: "appeared" }, "rX");

    await act(async () => {
      await result.current.saveNow().catch(() => undefined);
    });
    // Never "skip the check": the expectation is explicit null, so the
    // create race conflicts instead of overwriting the appeared file.
    expect(persist).toHaveBeenCalledWith(
      { text: "v1" },
      { expectedRev: null, force: false },
    );
    expect(result.current.hasConflict).toBe(true);
    expect(getDisk()).toEqual({ text: "appeared" });
  });

  it("chains CAS revisions across saves without false conflicts", async () => {
    const { result, persist } = setupCasGuarded();
    act(() => result.current.markLoaded(PATH, { text: "v1" }, "r1"));
    act(() => result.current.triggerSave());
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    await flushMicrotasks();
    expect(result.current.hasConflict).toBe(false);

    act(() => result.current.triggerSave());
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    await flushMicrotasks();
    expect(persist).toHaveBeenLastCalledWith(
      { text: "v1" },
      { expectedRev: "r2", force: false },
    );
    expect(result.current.hasConflict).toBe(false);
  });

  it("keep-mine after a CAS conflict saves with force and clears the conflict", async () => {
    const { result, persist, getDisk, setDisk, setPayload } = setupCasGuarded();
    act(() => result.current.markLoaded(PATH, { text: "v1" }, "r1"));
    setPayload({ text: "mine" });
    setDisk({ text: "v2" }, "rX");

    await act(async () => {
      await result.current.saveNow().catch(() => undefined);
    });
    expect(result.current.hasConflict).toBe(true);

    await act(async () => {
      await result.current.resolveConflictKeepMine();
    });
    expect(persist).toHaveBeenLastCalledWith(
      { text: "mine" },
      { expectedRev: "r1", force: true },
    );
    expect(getDisk()).toEqual({ text: "mine" });
    expect(result.current.hasConflict).toBe(false);
  });

  it("resolveConflictReload discards local edits and reloads from disk", async () => {
    const { result, persist, onExternalReload, setDisk, setPayload } =
      setupGuarded();
    act(() => result.current.markLoaded(PATH, { text: "v1" }));
    setPayload({ text: "mine" });
    act(() => result.current.triggerSave());
    setDisk({ text: "v2" });
    await fireExternal(batchFor(PATH));
    expect(result.current.hasConflict).toBe(true);

    await act(async () => {
      await result.current.resolveConflictReload();
    });
    await flushMicrotasks();
    expect(onExternalReload).toHaveBeenCalled();
    expect(result.current.hasConflict).toBe(false);
    expect(persist).not.toHaveBeenCalled();
  });

  it("conflicted unmount flush writes nothing to disk", async () => {
    const { result, persist, unmount, setDisk } = setupGuarded();
    act(() => result.current.markLoaded(PATH, { text: "v1" }));
    act(() => result.current.triggerSave());
    setDisk({ text: "v2" });
    await fireExternal(batchFor(PATH));

    unmount();
    expect(persist).not.toHaveBeenCalled();
  });

  it("normalizes downstream coded persist failures", async () => {
    const persist = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error("stale write"), { code: "conflict" }),
      );
    const { result } = renderHook(() =>
      useDebouncedDocument<Doc>({
        tab: { id: "tab-coded", path: PATH, title: "board" },
        debounceMs: 50,
        serialize: () => ({ text: "mine" }),
        persist,
      }),
    );
    act(() => result.current.markLoaded(PATH, { text: "v1" }));
    act(() => result.current.triggerSave());

    let caught: unknown = null;
    await act(async () => {
      try {
        await result.current.saveNow();
      } catch (e) {
        caught = e;
      }
    });
    expect(caught).toBeInstanceOf(DocumentConflictError);
    expect(result.current.hasConflict).toBe(true);
  });

  it("defers the external decision while a save is in flight (own-save echo)", async () => {
    let payload: Doc = { text: "mine" };
    let disk: Doc = { text: "v1" };
    let resolvePersist: () => void = () => {};
    const persist = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePersist = resolve;
        }),
    );
    const holder: { markLoaded?: (path: string, doc?: Doc) => void } = {};
    const onExternalReload = vi.fn(async () => {
      payload = disk;
      holder.markLoaded?.(PATH, disk);
    });
    const rendered = renderHook(() =>
      useDebouncedDocument<Doc>({
        tab: { id: "tab-flight", path: PATH, title: "board" },
        debounceMs: 50,
        serialize: () => payload,
        persist,
        readDisk: async () => disk,
        onExternalReload,
      }),
    );
    holder.markLoaded = rendered.result.current.markLoaded;
    const { result } = rendered;
    act(() => result.current.markLoaded(PATH, { text: "v1" }));
    act(() => result.current.triggerSave());

    let saving: Promise<void> = Promise.resolve();
    act(() => {
      saving = result.current.saveNow();
    });
    await flushMicrotasks();
    expect(persist).toHaveBeenCalledTimes(1);

    // The watcher echo of our own write lands mid-save.
    await fireExternal(batchFor(PATH));
    expect(result.current.hasConflict).toBe(false);

    disk = { text: "mine" };
    await act(async () => {
      resolvePersist();
      await saving;
    });
    await flushMicrotasks();
    expect(result.current.hasConflict).toBe(false);
    expect(onExternalReload).not.toHaveBeenCalled();
  });

  it("genuine external edit during a save reloads after settle when clean", async () => {
    let payload: Doc = { text: "mine" };
    let disk: Doc = { text: "v1" };
    let resolvePersist: () => void = () => {};
    const persist = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePersist = resolve;
        }),
    );
    const holder: { markLoaded?: (path: string, doc?: Doc) => void } = {};
    const onExternalReload = vi.fn(async () => {
      payload = disk;
      holder.markLoaded?.(PATH, disk);
    });
    const rendered = renderHook(() =>
      useDebouncedDocument<Doc>({
        tab: { id: "tab-flight2", path: PATH, title: "board" },
        debounceMs: 50,
        serialize: () => payload,
        persist,
        readDisk: async () => disk,
        onExternalReload,
      }),
    );
    holder.markLoaded = rendered.result.current.markLoaded;
    const { result } = rendered;
    act(() => result.current.markLoaded(PATH, { text: "v1" }));
    act(() => result.current.triggerSave());

    let saving: Promise<void> = Promise.resolve();
    act(() => {
      saving = result.current.saveNow();
    });
    await flushMicrotasks();
    expect(persist).toHaveBeenCalledTimes(1);

    await fireExternal(batchFor(PATH));
    // An external writer lands after our write, before the settle recheck.
    disk = { text: "external-after" };
    await act(async () => {
      resolvePersist();
      await saving;
    });
    await flushMicrotasks();
    expect(onExternalReload).toHaveBeenCalledTimes(1);
    expect(result.current.hasConflict).toBe(false);
    expect(payload).toEqual({ text: "external-after" });
  });

  it("fails closed when the pre-save probe read fails non-conflict: no overwrite, stays dirty", async () => {
    const markTabDirty = vi.fn();
    installViewServices({
      markTabDirty,
      showNotice,
      onFileChanged: (h: (batch: FileChangeBatch) => void) => {
        handler = h;
        return () => {
          handler = null;
        };
      },
    } as unknown as ViewServices);
    const payload: Doc = { text: "mine" };
    const disk: Doc = { text: "v1" };
    const persist = vi.fn().mockResolvedValue(undefined);
    const readDisk = vi.fn(async () => disk);
    const { result } = renderHook(() =>
      useDebouncedDocument<Doc>({
        tab: { id: "tab-probe", path: PATH, title: "board" },
        debounceMs: 50,
        serialize: () => payload,
        persist,
        readDisk,
      }),
    );
    act(() => result.current.markLoaded(PATH, { text: "v1" }));
    markTabDirty.mockClear();
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    readDisk.mockRejectedValueOnce(new Error("io read failed"));

    await act(async () => {
      await result.current.saveNow();
    });

    // Fail closed: the write did not land over a possibly-newer disk
    // version, the failure is not dressed up as a conflict, and the
    // document is still dirty for a retry.
    expect(persist).not.toHaveBeenCalled();
    expect(result.current.hasConflict).toBe(false);
    expect(markTabDirty).toHaveBeenCalledWith("tab-probe", true);

    // The baseline survived: with the probe healthy again the same save
    // lands against the matching disk version.
    await act(async () => {
      await result.current.saveNow();
    });
    expect(persist).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledWith(payload);
    errorSpy.mockRestore();
  });

  it("reload without a callback keeps conflict and dirty instead of pretending to resolve", async () => {
    const markTabDirty = vi.fn();
    installViewServices({
      markTabDirty,
      showNotice,
      onFileChanged: (h: (batch: FileChangeBatch) => void) => {
        handler = h;
        return () => {
          handler = null;
        };
      },
    } as unknown as ViewServices);
    let payload: Doc = { text: "v1" };
    let disk: Doc = { text: "v1" };
    const persist = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useDebouncedDocument<Doc>({
        tab: { id: "tab-reload-none", path: PATH, title: "board" },
        debounceMs: 50,
        serialize: () => payload,
        persist,
        readDisk: async () => disk,
        // No onExternalReload: there is no way to discard edits onto disk.
      }),
    );
    act(() => result.current.markLoaded(PATH, { text: "v1" }));
    payload = { text: "mine" };
    act(() => result.current.triggerSave());
    disk = { text: "v2" };
    await fireExternal(batchFor(PATH));
    expect(result.current.hasConflict).toBe(true);
    markTabDirty.mockClear();

    await act(async () => {
      await result.current.resolveConflictReload();
    });
    await flushMicrotasks();

    expect(result.current.hasConflict).toBe(true);
    expect(markTabDirty).not.toHaveBeenCalledWith("tab-reload-none", false);
    expect(persist).not.toHaveBeenCalled();

    // The edits are still there to keep: keep-mine force-saves them.
    await act(async () => {
      await result.current.resolveConflictKeepMine();
    });
    expect(persist).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledWith({ text: "mine" });
    expect(result.current.hasConflict).toBe(false);
  });

  it("reload whose callback never marks loaded keeps the conflict", async () => {
    let payload: Doc = { text: "v1" };
    let disk: Doc = { text: "v1" };
    const persist = vi.fn().mockResolvedValue(undefined);
    const onExternalReload = vi.fn(async () => {
      // Applies nothing: no markLoaded, so nothing resolved.
    });
    const { result } = renderHook(() =>
      useDebouncedDocument<Doc>({
        tab: { id: "tab-reload-noop", path: PATH, title: "board" },
        debounceMs: 50,
        serialize: () => payload,
        persist,
        readDisk: async () => disk,
        onExternalReload,
      }),
    );
    act(() => result.current.markLoaded(PATH, { text: "v1" }));
    payload = { text: "mine" };
    act(() => result.current.triggerSave());
    disk = { text: "v2" };
    await fireExternal(batchFor(PATH));
    expect(result.current.hasConflict).toBe(true);

    await act(async () => {
      await result.current.resolveConflictReload();
    });

    expect(onExternalReload).toHaveBeenCalledTimes(1);
    expect(result.current.hasConflict).toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it("isDocumentConflictError recognizes coded envelopes only, never message text", () => {
    expect(isDocumentConflictError(new DocumentConflictError())).toBe(true);
    expect(isDocumentConflictError({ code: "conflict" })).toBe(true);
    expect(
      isDocumentConflictError({ failure: { code: "conflict", message: "x" } }),
    ).toBe(true);
    expect(
      isDocumentConflictError({
        failure: { message: "Error: CONFLICT: note changed on disk" },
      }),
    ).toBe(false);
    expect(isDocumentConflictError(new Error("CONFLICT: changed"))).toBe(false);
    expect(isDocumentConflictError(new Error("io went wrong"))).toBe(false);
    expect(isDocumentConflictError({ code: "io" })).toBe(false);
    expect(isDocumentConflictError(null)).toBe(false);
  });
});
