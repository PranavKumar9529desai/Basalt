import { EditorState } from "@codemirror/state";
import { describe, expect, it, vi } from "vitest";
import { TransportCallError } from "@workspace/platform";
import {
  EditorControllerRegistry,
  setEditorControllerRegistryForTest,
} from "../registry";

const editorControllerRegistry = new EditorControllerRegistry();
setEditorControllerRegistryForTest(editorControllerRegistry);
import {
  NoteCasTracker,
  isConflictError,
  readNotePayload,
  runCasSave,
  runSaveConflictCopy,
  saveNotePayload,
  savedTextFingerprint,
  type CasSaveContext,
} from "./saveCas";
import type { NoteIO } from "./types";

function makeStubIO(overrides: Partial<NoteIO> = {}): NoteIO {
  return {
    readFile: vi.fn().mockResolvedValue("disk"),
    readFileWithRev: vi.fn().mockResolvedValue({ content: "disk", rev: "rev-1" }),
    saveFile: vi.fn().mockImplementation(async (_p, c) => c),
    saveFileWithRev: vi.fn().mockImplementation(async (_p, c) => ({
      content: c,
      rev: `rev:${c}`,
    })),
    saveConflictCopy: vi.fn().mockResolvedValue({
      path: "a conflict.md",
      name: "a conflict.md",
      rev: "rev-copy",
    }),
    setStatus: vi.fn(),
    setSaveStatus: vi.fn(),
    onFetchLinks: vi.fn().mockResolvedValue([]),
    onFetchTags: vi.fn().mockResolvedValue([]),
    runQuery: vi.fn().mockResolvedValue({ columns: [], rows: [], total: 0 }),
    runTasksQuery: vi.fn().mockResolvedValue({ columns: [], rows: [], total: 0 }),
    parseFrontmatter: () => null,
    ...overrides,
  };
}

function makeCasCtx(doc: string, io: NoteIO): {
  ctx: CasSaveContext;
  cas: NoteCasTracker;
  stateRef: { current: EditorState };
  dirty: Set<string>;
  cancelScheduledSave: ReturnType<typeof vi.fn<(path: string) => void>>;
  clearDirtyAfterResolution: ReturnType<
    typeof vi.fn<(path: string, isActive: boolean, emitNoteSaved: boolean) => void>
  >;
  onConflictChange: ReturnType<typeof vi.fn<(conflict: boolean) => void>>;
} {
  const cas = new NoteCasTracker();
  cas.setRev("a.md", "rev-1");
  const stateRef = { current: EditorState.create({ doc }) };
  const dirty = new Set(["a.md"]);
  const cancelScheduledSave = vi.fn<(path: string) => void>();
  const clearDirtyAfterResolution = vi.fn<
    (path: string, isActive: boolean, emitNoteSaved: boolean) => void
  >((path) => {
    dirty.delete(path);
  });
  const onConflictChange = vi.fn<(conflict: boolean) => void>();

  const ctx: CasSaveContext = {
    leafId: "leaf-pure",
    io,
    cas,
    getDocTarget: () => ({
      showing: false,
      isActive: true,
      state: stateRef.current,
      view: null,
    }),
    cacheDoc: (_p, next) => {
      stateRef.current = next;
    },
    getCachedState: () => stateRef.current,
    deleteCachedDoc: vi.fn(),
    isDirtyPath: (path) => dirty.has(path),
    cancelScheduledSave,
    markDirty: (path) => {
      dirty.add(path);
    },
    clearDirtyAfterResolution,
    onConflictChange,
  };

  return {
    ctx,
    cas,
    stateRef,
    dirty,
    cancelScheduledSave,
    clearDirtyAfterResolution,
    onConflictChange,
  };
}

const conflictError = () =>
  new TransportCallError({ code: "conflict", endpoint: "save_note_with_rev", message: "note changed on disk" });

describe("isConflictError", () => {
  it("detects conflicts by code across transport error shapes, never by message text", () => {
    expect(isConflictError(conflictError())).toBe(true);
    expect(
      isConflictError({ code: "conflict", endpoint: "save_note_with_rev", message: "note changed" }),
    ).toBe(true);
    expect(
      isConflictError({
        failure: { code: "conflict", endpoint: "save_note_with_rev", message: "note changed on disk" },
      }),
    ).toBe(true);
    expect(
      isConflictError({
        error: { code: "conflict", endpoint: "save_note_with_rev", message: "note changed on disk" },
      }),
    ).toBe(true);
    // Message text carries no contract: the legacy prefix alone is not a conflict.
    expect(isConflictError(new Error("CONFLICT: note changed"))).toBe(false);
    expect(
      isConflictError({
        failure: {
          code: "request_failed",
          endpoint: "save_note_with_rev",
          message: "Error: CONFLICT: note changed on disk",
        },
      }),
    ).toBe(false);
    expect(isConflictError("CONFLICT: deleted on disk")).toBe(false);
    expect(isConflictError(new Error("EACCES: permission denied"))).toBe(false);
    expect(isConflictError(new Error("conflict in prose"))).toBe(false);
    expect(isConflictError(null)).toBe(false);
  });
});

describe("NoteCasTracker", () => {
  it("tracks baseline revs, conflicts, rekey, and deletion", () => {
    const tracker = new NoteCasTracker();
    tracker.setRev("a.md", "rev-1");
    tracker.markConflict("a.md");
    expect(tracker.getRev("a.md")).toBe("rev-1");
    expect(tracker.hasConflict("a.md")).toBe(true);

    tracker.rekey("a.md", "b.md");
    expect(tracker.getRev("a.md")).toBeUndefined();
    expect(tracker.hasConflict("a.md")).toBe(false);
    expect(tracker.getRev("b.md")).toBe("rev-1");
    expect(tracker.hasConflict("b.md")).toBe(true);

    tracker.delete("b.md");
    expect(tracker.getRev("b.md")).toBeUndefined();
    expect(tracker.hasConflict("b.md")).toBe(false);
  });

  it("tracks saved-text fingerprints across set, match, rekey, and deletion", () => {
    const tracker = new NoteCasTracker();
    expect(tracker.matchesSavedText("a.md", "hello")).toBe(false);

    tracker.setSavedText("a.md", "hello");
    expect(tracker.matchesSavedText("a.md", "hello")).toBe(true);
    expect(tracker.matchesSavedText("a.md", "hellx")).toBe(false);
    expect(tracker.matchesSavedText("a.md", "hello ")).toBe(false);
    expect(tracker.getSavedFingerprint("a.md")).toBe(
      savedTextFingerprint("hello"),
    );

    tracker.rekey("a.md", "b.md");
    expect(tracker.matchesSavedText("a.md", "hello")).toBe(false);
    expect(tracker.matchesSavedText("b.md", "hello")).toBe(true);

    tracker.delete("b.md");
    expect(tracker.matchesSavedText("b.md", "hello")).toBe(false);
  });

  it("matchesSavedDoc rejects on length without materializing the doc", () => {
    const tracker = new NoteCasTracker();
    tracker.setSavedText("a.md", "hello");
    const doc = {
      length: 999,
      sliceString: vi.fn(() => {
        throw new Error("sliceString must not run on a length mismatch");
      }),
      toString: vi.fn(() => {
        throw new Error("toString must not run on a length mismatch");
      }),
    };
    expect(tracker.matchesSavedDoc("a.md", doc as never)).toBe(false);
    expect(doc.sliceString).not.toHaveBeenCalled();
    expect(doc.toString).not.toHaveBeenCalled();
    expect(tracker.getSavedLength("a.md")).toBe(5);
    expect(tracker.getSavedLength("missing.md")).toBeUndefined();
  });

  it("matchesSavedDoc rejects on the bounded sample without a full hash", () => {
    const tracker = new NoteCasTracker();
    tracker.setSavedText("a.md", "hello");
    const text = "xello";
    const doc = {
      length: text.length,
      sliceString: vi.fn((from: number, to?: number) =>
        text.slice(from, to),
      ),
      toString: vi.fn(() => {
        throw new Error("toString must not run on a sample mismatch");
      }),
    };
    expect(tracker.matchesSavedDoc("a.md", doc as never)).toBe(false);
    expect(doc.sliceString).toHaveBeenCalled();
    expect(doc.toString).not.toHaveBeenCalled();
  });

  it("matchesSavedDoc confirms exact bytes and rejects same-length edits the sample misses", () => {
    const tracker = new NoteCasTracker();
    const saved = "a".repeat(1000);
    tracker.setSavedText("a.md", saved);
    const docOf = (text: string) =>
      EditorState.create({ doc: text }).doc;
    expect(tracker.matchesSavedDoc("a.md", docOf(saved))).toBe(true);
    // Same length, changed at offset 100 — outside every sample window, so
    // only the full-hash confirmation rejects it.
    const edited = `${"a".repeat(100)}b${"a".repeat(899)}`;
    expect(tracker.matchesSavedDoc("a.md", docOf(edited))).toBe(false);
    expect(tracker.matchesSavedDoc("missing.md", docOf(saved))).toBe(false);
  });
});

describe("saveCas helpers", () => {
  it("falls back cleanly to legacy readFile/saveFile when CAS methods are absent", async () => {
    const io = makeStubIO({
      readFileWithRev: undefined,
      saveFileWithRev: undefined,
    });
    await expect(readNotePayload(io, "a.md")).resolves.toEqual({
      content: "disk",
      rev: undefined,
    });
    await expect(saveNotePayload(io, "a.md", "next")).resolves.toEqual({
      content: "next",
      rev: undefined,
    });
  });

  it("updates rev and mirrors post-lint content into cached state on runCasSave", async () => {
    editorControllerRegistry.clear();
    const io = makeStubIO({
      saveFileWithRev: vi.fn().mockResolvedValue({
        content: "linted",
        rev: "rev-linted",
      }),
    });
    const { ctx, cas, stateRef, clearDirtyAfterResolution } = makeCasCtx("unlinted  ", io);

    await runCasSave(ctx, "a.md");

    expect(io.saveFileWithRev).toHaveBeenCalledWith("a.md", "unlinted  ", {
      expectedRev: "rev-1",
      force: false,
    });
    expect(cas.getRev("a.md")).toBe("rev-linted");
    expect(stateRef.current.doc.toString()).toBe("linted");
    expect(clearDirtyAfterResolution).toHaveBeenCalledWith("a.md", true, true);
  });

  it("seeds the saved fingerprint from the written bytes on a successful save", async () => {
    editorControllerRegistry.clear();
    const io = makeStubIO({
      saveFileWithRev: vi.fn().mockResolvedValue({
        content: "linted",
        rev: "rev-linted",
      }),
    });
    const { ctx, cas } = makeCasCtx("unlinted  ", io);

    await runCasSave(ctx, "a.md");

    // The baseline an undo reconciles against is what disk holds now —
    // the lint-corrected text, not the bytes that were sent.
    expect(cas.matchesSavedText("a.md", "linted")).toBe(true);
    expect(cas.matchesSavedText("a.md", "unlinted  ")).toBe(false);
  });

  it("re-marks dirty when the document changes during save and the write resolves with other bytes", async () => {
    editorControllerRegistry.clear();
    let resolveSave: (result: { content: string; rev: string }) => void = () => {};
    const io = makeStubIO({
      saveFileWithRev: vi.fn().mockImplementation(
        () =>
          new Promise<{ content: string; rev: string }>((resolve) => {
            resolveSave = resolve;
          }),
      ),
    });
    const { ctx, cas, dirty, clearDirtyAfterResolution } = makeCasCtx("edited", io);
    cas.setSavedText("a.md", "saved");

    const saving = runCasSave(ctx, "a.md");
    // Undo back to the saved bytes mid-flight: reconcile against the
    // pre-write fingerprint cleared dirty, and the cache mirrors the undo.
    expect(cas.matchesSavedText("a.md", "saved")).toBe(true);
    dirty.delete("a.md");
    ctx.cacheDoc("a.md", EditorState.create({ doc: "saved" }));

    resolveSave({ content: "edited-linted", rev: "rev-2" });
    await saving;

    // Disk holds "edited-linted" but the document shows "saved": dirty
    // is restored at doc level, so quit cannot close over the gap.
    expect(dirty.has("a.md")).toBe(true);
    expect(clearDirtyAfterResolution).not.toHaveBeenCalled();
  });

  it("re-marks a background document dirty on concurrent edits during save", async () => {
    editorControllerRegistry.clear();
    let resolveSave: (result: { content: string; rev: string }) => void = () => {};
    const io = makeStubIO({
      saveFileWithRev: vi.fn().mockImplementation(
        () =>
          new Promise<{ content: string; rev: string }>((resolve) => {
            resolveSave = resolve;
          }),
      ),
    });
    const { ctx, cas, dirty, stateRef, clearDirtyAfterResolution } = makeCasCtx("edited", io);
    ctx.getDocTarget = () => ({
      showing: false,
      isActive: false,
      state: stateRef.current,
      view: null,
    });
    cas.setSavedText("a.md", "saved");

    const saving = runCasSave(ctx, "a.md");
    dirty.delete("a.md");
    ctx.cacheDoc("a.md", EditorState.create({ doc: "saved" }));

    resolveSave({ content: "edited-linted", rev: "rev-2" });
    await saving;

    expect(dirty.has("a.md")).toBe(true);
    expect(clearDirtyAfterResolution).not.toHaveBeenCalled();
    expect(io.setSaveStatus).not.toHaveBeenCalledWith("unsaved");
  });

  it("leaves the saved fingerprint untouched when the save fails", async () => {
    editorControllerRegistry.clear();
    const io = makeStubIO({
      saveFileWithRev: vi.fn().mockRejectedValue(new Error("disk full")),
    });
    const { ctx, cas, dirty } = makeCasCtx("mine", io);
    cas.setSavedText("a.md", "previously saved");

    await runCasSave(ctx, "a.md");

    expect(cas.matchesSavedText("a.md", "previously saved")).toBe(true);
    expect(cas.matchesSavedText("a.md", "mine")).toBe(false);
    expect(dirty.has("a.md")).toBe(true);
  });

  it("marks conflict without clearing dirty on coded conflict and leaves conflict untouched on other errors", async () => {
    editorControllerRegistry.clear();
    const io = makeStubIO({
      saveFileWithRev: vi
        .fn()
        .mockRejectedValueOnce(conflictError())
        .mockRejectedValueOnce(new Error("EACCES: disk full")),
    });
    const { ctx, cas, dirty, cancelScheduledSave, onConflictChange } = makeCasCtx("mine", io);

    await runCasSave(ctx, "a.md");
    expect(cas.hasConflict("a.md")).toBe(true);
    expect(dirty.has("a.md")).toBe(true);
    expect(cancelScheduledSave).toHaveBeenCalledWith("a.md");
    expect(onConflictChange).toHaveBeenLastCalledWith(true);
    expect(io.setSaveStatus).toHaveBeenLastCalledWith("conflict");

    cas.clearConflict("a.md");
    await runCasSave(ctx, "a.md");
    expect(cas.hasConflict("a.md")).toBe(false);
    expect(io.setSaveStatus).toHaveBeenLastCalledWith("unsaved");
    expect(io.setStatus).toHaveBeenLastCalledWith("Save error: Error: EACCES: disk full");
  });

  it("clears conflict without overwriting baseline rev on runSaveConflictCopy", async () => {
    editorControllerRegistry.clear();
    const io = makeStubIO();
    const { ctx, cas, clearDirtyAfterResolution, onConflictChange } = makeCasCtx("unsaved draft", io);
    cas.markConflict("a.md");

    const result = await runSaveConflictCopy(ctx, "a.md");

    expect(result).toEqual({
      path: "a conflict.md",
      name: "a conflict.md",
      rev: "rev-copy",
    });
    expect(cas.hasConflict("a.md")).toBe(false);
    expect(cas.getRev("a.md")).toBe("rev-1");
    expect(clearDirtyAfterResolution).toHaveBeenCalledWith("a.md", true, false);
    expect(onConflictChange).toHaveBeenLastCalledWith(false);
    expect(io.setSaveStatus).toHaveBeenLastCalledWith("saved");
    expect(io.setStatus).toHaveBeenLastCalledWith("Saved conflict copy: a conflict.md");
  });
});
