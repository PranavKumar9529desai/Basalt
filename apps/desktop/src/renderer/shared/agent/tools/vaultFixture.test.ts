import { beforeEach, describe, expect, it, vi } from "vitest";

import { vaultFixture } from "./vaultFixture";

const mocks = vi.hoisted(() => ({
  createFolder: vi.fn(),
  searchFiles: vi.fn(),
  createNote: vi.fn(),
  saveNote: vi.fn(),
  trashPaths: vi.fn(),
}));

vi.mock("@workspace/platform", () => ({
  queries: {
    create_folder: mocks.createFolder,
    search_files: mocks.searchFiles,
    create_note: mocks.createNote,
    save_note: mocks.saveNote,
  },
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

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.createFolder.mockResolvedValue(ok(undefined));
  mocks.saveNote.mockResolvedValue(ok(undefined));
  mocks.trashPaths.mockResolvedValue(undefined);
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
    expect(mocks.createNote).not.toHaveBeenCalled();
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
    expect(mocks.searchFiles).toHaveBeenCalledTimes(1);
    expect(mocks.createNote).toHaveBeenCalledTimes(1);
    expect(mocks.saveNote).toHaveBeenCalledTimes(1);
  });
});
