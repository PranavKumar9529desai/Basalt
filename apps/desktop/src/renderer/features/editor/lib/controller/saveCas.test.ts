import { EditorState } from "@codemirror/state";
import { describe, expect, it, vi } from "vitest";
import { TransportCallError } from "@workspace/platform";
import { isConflict } from "@workspace/utils";
import {
  EditorControllerRegistry,
  setEditorControllerRegistryForTest,
} from "../registry";

const editorControllerRegistry = new EditorControllerRegistry();
setEditorControllerRegistryForTest(editorControllerRegistry);
import { savedTextFingerprint } from "@workspace/app-api";
import {
  readNotePayload,
  runCasSave,
  runReloadActiveFromDisk,
  runSaveConflictCopy,
  saveNotePayload,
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
  stateRef: { current: EditorState };
  dirty: Set<string>;
  conflicts: Set<string>;
  flushLease: ReturnType<typeof vi.fn<(path: string, force: boolean) => Promise<boolean>>>;
  clearDirtyAfterResolution: ReturnType<
    typeof vi.fn<(path: string, isActive: boolean, emitNoteSaved: boolean) => void>
  >;
  onConflictChange: ReturnType<typeof vi.fn<(conflict: boolean) => void>>;
  rebaseLease: ReturnType<
    typeof vi.fn<(path: string, doc: string, rev: string | null, fingerprint?: string) => void>
  >;
} {
  const stateRef = { current: EditorState.create({ doc }) };
  const dirty = new Set(["a.md"]);
  const conflicts = new Set<string>();
  const clearDirtyAfterResolution = vi.fn<
    (path: string, isActive: boolean, emitNoteSaved: boolean) => void
  >((path) => {
    dirty.delete(path);
  });
  const onConflictChange = vi.fn<(conflict: boolean) => void>();
  const flushLease = vi.fn<(path: string, force: boolean) => Promise<boolean>>(
    async () => true,
  );
  const rebaseLease = vi.fn<
    (path: string, doc: string, rev: string | null, fingerprint?: string) => void
  >();

  const ctx: CasSaveContext = {
    io,
    getDocTarget: () => ({
      showing: false,
      isActive: true,
      state: stateRef.current,
      view: null,
    }),
    cacheDoc: (_p, next) => {
      stateRef.current = next;
    },
    deleteCachedDoc: vi.fn(),
    isDirtyPath: (path) => dirty.has(path),
    markDirty: (path) => {
      dirty.add(path);
    },
    clearDirtyAfterResolution,
    onConflictChange,
    flushLease,
    hasConflict: (path) => conflicts.has(path),
    rebaseLease,
    refreshLeaseBaseline: async () => {
      conflicts.delete("a.md");
    },
  };

  return {
    ctx,
    stateRef,
    dirty,
    conflicts,
    flushLease,
    clearDirtyAfterResolution,
    onConflictChange,
    rebaseLease,
  };
}

const conflictError = () =>
  new TransportCallError({ code: "conflict", endpoint: "save_note_with_rev", message: "note changed on disk" });

describe("isConflict", () => {
  it("detects conflicts by code across transport error shapes, never by message text", () => {
    expect(isConflict(conflictError())).toBe(true);
    expect(
      isConflict({ code: "conflict", endpoint: "save_note_with_rev", message: "note changed" }),
    ).toBe(true);
    expect(
      isConflict({
        failure: { code: "conflict", endpoint: "save_note_with_rev", message: "note changed on disk" },
      }),
    ).toBe(true);
    expect(
      isConflict({
        error: { code: "conflict", endpoint: "save_note_with_rev", message: "note changed on disk" },
      }),
    ).toBe(true);
    // Message text carries no contract: the legacy prefix alone is not a conflict.
    expect(isConflict(new Error("CONFLICT: note changed"))).toBe(false);
    expect(
      isConflict({
        failure: {
          code: "request_failed",
          endpoint: "save_note_with_rev",
          message: "Error: CONFLICT: note changed on disk",
        },
      }),
    ).toBe(false);
    expect(isConflict("CONFLICT: deleted on disk")).toBe(false);
    expect(isConflict(new Error("EACCES: permission denied"))).toBe(false);
    expect(isConflict(new Error("conflict in prose"))).toBe(false);
    expect(isConflict(null)).toBe(false);
  });
});

describe("savedTextFingerprint parity vectors", () => {
  it("matches the Rust saved-text fingerprint vectors across encodings", () => {
    const vectors: Array<[string, string]> = [
      ["hello", "5:4f9f2cab:4f9f2cab"],
      ["# Heading\n\nBody text.\n", "22:d3ac1d63:d3ac1d63"],
      ["日本語のノート\n中文内容\n", "13:9eeb1954:9eeb1954"],
      ["🚀👩‍👩‍👧‍👦✨", "14:9baab662:9baab662"],
      ["line one\r\nline two\r\n", "20:da0f7307:da0f7307"],
      ["\uFEFF# Café\n", "8:25ebc512:25ebc512"],
      ["", "0:811c9dc5:811c9dc5"],
      ["a".repeat(200), "200:4e48052d:29c33205"],
      [`a${"🚀".repeat(70)}`, "141:ac48d1d4:e44026a4"],
      ["日本語と🚀のノート\r\n".repeat(12), "144:3fdea05:10084ec5"],
    ];
    for (const [text, expected] of vectors) {
      expect(savedTextFingerprint(text)).toBe(expected);
    }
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

  it("preserves an optional bundle fingerprint through readNotePayload", async () => {
    const io = makeStubIO({
      readFileWithRev: vi.fn().mockResolvedValue({
        content: "disk",
        rev: "rev-1",
        fingerprint: "4:deadbeef:deadbeef",
      }),
    });
    await expect(readNotePayload(io, "a.md")).resolves.toEqual({
      content: "disk",
      rev: "rev-1",
      fingerprint: "4:deadbeef:deadbeef",
    });
  });

  it("delegates written-byte settlement to the authority lease", async () => {
    editorControllerRegistry.clear();
    const io = makeStubIO();
    const { ctx, flushLease, stateRef, clearDirtyAfterResolution } = makeCasCtx(
      "unlinted  ",
      io,
    );

    await runCasSave(ctx, "a.md");

    expect(flushLease).toHaveBeenCalledWith("a.md", false);
    // The authority settlement owns written bytes/cache/finalization; the
    // helper only drives the lease and the save indicator.
    expect(io.setSaveStatus).toHaveBeenCalledWith("saving");
    expect(stateRef.current.doc.toString()).toBe("unlinted  ");
    expect(clearDirtyAfterResolution).not.toHaveBeenCalled();
  });

  it("reports conflict without clearing dirty and surfaces other save errors", async () => {
    editorControllerRegistry.clear();
    const io = makeStubIO();
    const { ctx, conflicts, dirty, onConflictChange, flushLease } = makeCasCtx(
      "mine",
      io,
    );
    flushLease
      .mockImplementationOnce(async () => {
        conflicts.add("a.md");
        throw conflictError();
      })
      .mockRejectedValueOnce(new Error("EACCES: disk full"));

    await runCasSave(ctx, "a.md");
    expect(conflicts.has("a.md")).toBe(true);
    expect(dirty.has("a.md")).toBe(true);
    expect(onConflictChange).toHaveBeenLastCalledWith(true);
    expect(io.setSaveStatus).toHaveBeenLastCalledWith("conflict");

    conflicts.delete("a.md");
    await runCasSave(ctx, "a.md");
    expect(conflicts.has("a.md")).toBe(false);
    expect(io.setSaveStatus).toHaveBeenLastCalledWith("unsaved");
    expect(io.setStatus).toHaveBeenLastCalledWith("Save error: Error: EACCES: disk full");
  });

  it("clears conflict UI after a successful conflicting save resolves", async () => {
    editorControllerRegistry.clear();
    const io = makeStubIO();
    const { ctx, conflicts, onConflictChange, flushLease } = makeCasCtx(
      "mine",
      io,
    );
    conflicts.add("a.md");

    await runCasSave(ctx, "a.md", { force: true });

    expect(flushLease).toHaveBeenCalledWith("a.md", true);
    expect(onConflictChange).toHaveBeenLastCalledWith(false);
    expect(io.setStatus).toHaveBeenLastCalledWith(null);
  });

  it("clears conflict on runSaveConflictCopy without touching the baseline", async () => {
    editorControllerRegistry.clear();
    const io = makeStubIO();
    const { ctx, conflicts, clearDirtyAfterResolution, onConflictChange } = makeCasCtx("unsaved draft", io);
    conflicts.add("a.md");

    const result = await runSaveConflictCopy(ctx, "a.md");

    expect(result).toEqual({
      path: "a conflict.md",
      name: "a conflict.md",
      rev: "rev-copy",
    });
    expect(conflicts.has("a.md")).toBe(false);
    expect(clearDirtyAfterResolution).toHaveBeenCalledWith("a.md", true, false);
    expect(onConflictChange).toHaveBeenLastCalledWith(false);
    expect(io.setSaveStatus).toHaveBeenLastCalledWith("saved");
    expect(io.setStatus).toHaveBeenLastCalledWith("Saved conflict copy: a conflict.md");
  });

  it("passes the bundle fingerprint through the discard/reload path", async () => {
    editorControllerRegistry.clear();
    const io = makeStubIO({
      readFileWithRev: vi.fn().mockResolvedValue({
        content: "external v2",
        rev: "rev-ext-2",
        fingerprint: "11:rust-fp:rust-fp",
      }),
    });
    const { ctx, rebaseLease } = makeCasCtx("mine", io);
    const view = {
      state: EditorState.create({ doc: "mine" }),
      setState(next: EditorState) {
        this.state = next;
      },
    };
    await runReloadActiveFromDisk(
      ctx,
      { id: "tab-a", path: "a.md", title: "a" },
      view as never,
      [],
      () => true,
      () => {},
      () => {},
    );
    expect(rebaseLease).toHaveBeenCalledWith(
      "a.md",
      "external v2",
      "rev-ext-2",
      "11:rust-fp:rust-fp",
    );
  });
});
