import { beforeEach, describe, expect, it, vi } from "vitest";

import { vaultFixture } from "./vaultFixture";

const mocks = vi.hoisted(() => ({
  createFolder: vi.fn(),
  searchFiles: vi.fn(),
  createNote: vi.fn(),
  saveNote: vi.fn(),
  saveBase: vi.fn(),
  movePaths: vi.fn(),
  saveAttachmentBytes: vi.fn(),
  trashPaths: vi.fn(),
}));

vi.mock("../../session/liveEndpoints", () => ({
  getLiveEndpoints: () => ({
    queries: {
      create_folder: mocks.createFolder,
      search_files: mocks.searchFiles,
      create_note: mocks.createNote,
      save_note: mocks.saveNote,
      save_base: mocks.saveBase,
      move_paths: mocks.movePaths,
    },
    bytes: {
      save_attachment_bytes: mocks.saveAttachmentBytes,
    },
  }),
}));

vi.mock("@workspace/platform", () => ({
  trashPaths: mocks.trashPaths,
  expectSuccess: (outcome: {
    ok: boolean;
    value?: unknown;
    error?: { code: string; message: string };
  }) => {
    if (!outcome.ok) {
      throw new Error(`${outcome.error?.code}: ${outcome.error?.message}`);
    }
    return outcome.value;
  },
}));

vi.mock("../../actions/workspaceActions", () => ({
  openNote: vi.fn(async () => undefined),
  refreshTree: vi.fn(async () => undefined),
}));

vi.mock("../../actions/appRuntimeRef", () => ({
  getAppRuntime: () => undefined,
}));

vi.mock("../../actions/workspaceLeaves", () => ({
  leafPath: () => null,
}));

const ok = (value: unknown) => ({ ok: true, value });

beforeEach(async () => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.createFolder.mockResolvedValue(ok(undefined));
  mocks.saveNote.mockResolvedValue(ok(undefined));
  mocks.saveBase.mockResolvedValue(ok({ path: "saved.base", saved: true, rev: "r1" }));
  mocks.movePaths.mockResolvedValue(ok({ success: true }));
  mocks.trashPaths.mockResolvedValue(undefined);
  await vaultFixture({ action: "cleanup" });
});

describe("vaultFixture seed", () => {
  it("propagates a search failure instead of masking it as no stale fixtures", async () => {
    mocks.searchFiles.mockResolvedValue({
      ok: false,
      error: { code: "internal", endpoint: "search_files", message: "index broken" },
    });

    await expect(vaultFixture({ action: "seed" })).rejects.toThrow(
      /index broken/,
    );
  });

  it("seeds the fixture when the stale-fixture search succeeds", async () => {
    mocks.searchFiles.mockResolvedValue(ok([]));
    mocks.createNote.mockResolvedValue(
      ok({ path: "_agent_fixtures/seeded.md" }),
    );

    await expect(vaultFixture({ action: "seed" })).resolves.toMatchObject({
      action: "seed",
      path: "_agent_fixtures/seeded.md",
    });
  });
});

const encode = (value: string): number[] => [...new TextEncoder().encode(value)];

describe("vaultFixture files seeding", () => {
  it("seeds nested markdown and md-variant files without the default preset", async () => {
    const folders: Array<{ name: string; parent: string | null }> = [];
    mocks.createFolder.mockImplementation(
      async (args: { name: string; parent: string | null }) => {
        folders.push(args);
        return ok(undefined);
      },
    );
    mocks.createNote.mockImplementation(
      async ({ name, parent }: { name: string; parent: string }) =>
        ok({ path: `${parent}/${name}` }),
    );

    const result = (await vaultFixture({
      action: "seed",
      files: [
        { path: "nested/dir/note.md", content: "# Hi" },
        { path: "boards/tasks.kanban.md", content: "# Board\n" },
        { path: "calendar/events.calendar.md", content: "# Calendar\n" },
        { path: "drawings/sketch.excalidraw.md", content: "# Drawing\n" },
      ],
    })) as {
      preset: string | null;
      path: string;
      files: Array<{
        path: string;
        kind: string;
        chars: number | null;
        lines: number | null;
        source: string;
      }>;
      paths: string[];
      opened: boolean;
    };

    expect(result.preset).toBeNull();
    expect(result.path).toBe("_agent_fixtures/nested/dir/note.md");
    expect(result.files.map((file) => file.path)).toEqual([
      "_agent_fixtures/nested/dir/note.md",
      "_agent_fixtures/boards/tasks.kanban.md",
      "_agent_fixtures/calendar/events.calendar.md",
      "_agent_fixtures/drawings/sketch.excalidraw.md",
    ]);
    expect(result.files.map((file) => file.kind)).toEqual([
      "markdown",
      "markdown",
      "markdown",
      "markdown",
    ]);
    expect(result.files[0]).toMatchObject({
      chars: 4,
      lines: 1,
      source: "text",
    });
    expect(result.paths).toHaveLength(4);
    expect(result.opened).toBe(false);
    expect(folders).toEqual(
      expect.arrayContaining([
        { name: "_agent_fixtures", parent: null },
        { name: "nested", parent: "_agent_fixtures" },
        { name: "dir", parent: "_agent_fixtures/nested" },
        { name: "boards", parent: "_agent_fixtures" },
      ]),
    );
  });

  it("saves .base files through save_base with force", async () => {
    let savedArgs: Record<string, unknown> | null = null;
    mocks.saveBase.mockImplementation(async (args: Record<string, unknown>) => {
      savedArgs = args;
      return ok({ path: args.path, saved: true, rev: "r2" });
    });

    const result = (await vaultFixture({
      action: "seed",
      files: [
        {
          path: "_agent_fixtures/meta/tasks.base",
          content: "views:\n  - name: Grid\n    type: table\n",
        },
      ],
    })) as {
      files: Array<{
        path: string;
        kind: string;
        source: string;
        chars: number | null;
      }>;
    };
    expect(result.files[0]).toMatchObject({
      path: "_agent_fixtures/meta/tasks.base",
      kind: "base",
      source: "base",
    });
    expect(result.files[0]?.chars).toBeGreaterThan(10);
    expect(savedArgs).toMatchObject({
      path: "_agent_fixtures/meta/tasks.base",
      expected_rev: null,
      force: true,
    });
  });

  it("writes binary base64 and text assets then moves them under nested folders", async () => {
    const captured: {
      args?: Record<string, unknown>;
      bytes?: Uint8Array;
      move?: Record<string, unknown>;
    } = {};
    mocks.saveAttachmentBytes.mockImplementation(
      async (args: Record<string, unknown>, bytes: Uint8Array) => {
        captured.args = args;
        captured.bytes = bytes;
        const name = String(args.name);
        return ok({ path: `_attachments/${name}`, name });
      },
    );
    mocks.movePaths.mockImplementation(
      async (args: Record<string, unknown>) => {
        captured.move = args;
        return ok({ success: true });
      },
    );

    const binary = (await vaultFixture({
      action: "seed",
      files: [{ path: "assets/photo.png", base64: btoa("PNGDATA") }],
    })) as {
      files: Array<{
        path: string;
        kind: string;
        bytes: number;
        source: string;
        lines: number | null;
      }>;
    };
    expect(binary.files[0]).toMatchObject({
      path: "_agent_fixtures/assets/photo.png",
      kind: "binary",
      bytes: 7,
      source: "base64",
      lines: null,
    });
    expect(captured.args).toEqual({ name: "photo.png", note_path: null });
    expect([...(captured.bytes ?? [])]).toEqual(encode("PNGDATA"));
    expect(captured.move).toEqual({
      source_paths: ["_attachments/photo.png"],
      destination_rel_path: "_agent_fixtures/assets",
    });

    captured.args = undefined;
    captured.bytes = undefined;
    captured.move = undefined;
    mocks.saveAttachmentBytes.mockImplementation(
      async (args: Record<string, unknown>, bytes: Uint8Array) => {
        captured.args = args;
        captured.bytes = bytes;
        const name = String(args.name);
        return ok({ path: `_attachments/${name}`, name });
      },
    );
    const text = (await vaultFixture({
      action: "seed",
      files: [{ path: "data/file.txt", content: "hello" }],
    })) as {
      files: Array<{ path: string; source: string; bytes: number }>;
    };
    expect(text.files[0]).toMatchObject({
      path: "_agent_fixtures/data/file.txt",
      source: "text",
      bytes: 5,
    });
    expect([...(captured.bytes ?? [])]).toEqual(encode("hello"));
  });

  it("rejects traversal, absolute, duplicate and malformed file entries", async () => {
    await expect(
      vaultFixture({
        action: "seed",
        files: [{ path: "../escape.md", content: "x" }],
      }),
    ).rejects.toThrow(/invalid fixture path/);
    await expect(
      vaultFixture({
        action: "seed",
        files: [{ path: "/etc/escape.md", content: "x" }],
      }),
    ).rejects.toThrow(/must be relative/);
    await expect(
      vaultFixture({
        action: "seed",
        files: [{ path: "a\\b.md", content: "x" }],
      }),
    ).rejects.toThrow(/forward slashes/);
    await expect(
      vaultFixture({ action: "seed", files: [{ path: "_agent_fixtures" }] }),
    ).rejects.toThrow(/must name a file/);
    await expect(
      vaultFixture({
        action: "seed",
        files: [
          { path: "a.md", content: "one" },
          { path: "_agent_fixtures/a.md", content: "two" },
        ],
      }),
    ).rejects.toThrow(/duplicate fixture path/);
    await expect(
      vaultFixture({
        action: "seed",
        files: [{ path: "a.md", content: "x", base64: "eA==" }],
      }),
    ).rejects.toThrow(/cannot set both/);
    await expect(
      vaultFixture({
        action: "seed",
        files: [{ path: "a.md", base64: "eA==" }],
      }),
    ).rejects.toThrow(/base64 is only supported for binary/);
    await expect(
      vaultFixture({ action: "seed", files: "not-an-array" }),
    ).rejects.toThrow(/must be an array/);
  });

  it("combines a named preset with files and cleans up all seeded paths", async () => {
    mocks.searchFiles.mockResolvedValue(ok([]));
    mocks.createNote.mockImplementation(
      async ({ name, parent }: { name: string; parent: string }) =>
        ok({ path: `${parent}/${name}${name.endsWith(".md") ? "" : ".md"}` }),
    );
    const result = (await vaultFixture({
      action: "seed",
      preset: "custom",
      name: "probe",
      content: "preset body",
      files: [{ path: "extra.md", content: "extra body" }],
    })) as {
      preset: string | null;
      path: string;
      paths: string[];
      files: Array<{ path: string }>;
    };
    expect(result.preset).toBe("custom");
    expect(result.path).toBe("_agent_fixtures/probe.md");
    expect(result.paths).toEqual([
      "_agent_fixtures/probe.md",
      "_agent_fixtures/extra.md",
    ]);

    const cleaned = (await vaultFixture({ action: "cleanup" })) as {
      cleaned: string[];
    };
    expect(cleaned.cleaned).toEqual(
      expect.arrayContaining([
        "_agent_fixtures/probe.md",
        "_agent_fixtures/extra.md",
      ]),
    );
    const listed = (await vaultFixture({ action: "list" })) as {
      seeded: string[];
    };
    expect(listed.seeded).toEqual([]);
  });
});
