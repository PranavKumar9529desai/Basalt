import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { sendMock } = vi.hoisted(() => ({ sendMock: vi.fn() }));

vi.mock("@workspace/views", () => ({
  getViewEndpoints: () => ({
    queries: {
      create_untitled_note: (args: Record<string, unknown>) =>
        sendMock("create_untitled_note", args).then((value: unknown) => ({
          ok: true,
          value,
        })),
    },
  }),
}));

vi.mock("@workspace/platform", () => ({
  sendDirectCommand: (command: string, args?: Record<string, unknown>) =>
    sendMock(command, args),
  queries: {
    create_untitled_note: (args: Record<string, unknown>) =>
      sendMock("create_untitled_note", args).then((value: unknown) => ({
        ok: true,
        value,
      })),
  },
  expectSuccess: (outcome: { ok: boolean; value?: unknown; error?: unknown }) => {
    if (!outcome.ok) throw outcome.error;
    return outcome.value;
  },
}));

type ActionsModule = typeof import("./folderActions");
type Services = Parameters<ActionsModule["createUntitledNoteInFolder"]>[1];

let createUntitledNoteInFolder: ActionsModule["createUntitledNoteInFolder"];

beforeAll(async () => {
  createUntitledNoteInFolder = (await import("./folderActions"))
    .createUntitledNoteInFolder;
});

describe("createUntitledNoteInFolder", () => {
  const events: string[] = [];
  const sent: Array<[string, unknown]> = [];
  const services = {
    refreshVaultTree: async () => {
      events.push("tree");
    },
    openNote: async (path: string, options?: { mode?: string }) => {
      events.push(`open:${path}:${options?.mode ?? ""}`);
      return path;
    },
  } as unknown as Services;
  const refresh = async () => {
    events.push("refresh");
  };

  beforeEach(() => {
    events.length = 0;
    sent.length = 0;
    sendMock.mockReset();
    sendMock.mockImplementation(async (command: string, args?: unknown) => {
      sent.push([command, args]);
      return { path: "notes/Untitled.md", name: "Untitled" };
    });
  });

  it("creates through the direct command binding, then refreshes and opens", async () => {
    const created = await createUntitledNoteInFolder(
      "notes",
      services,
      refresh,
    );

    expect(created.path).toBe("notes/Untitled.md");
    expect(sent).toEqual([["create_untitled_note", { parent: "notes" }]]);
    expect(events).toEqual([
      "tree",
      "refresh",
      "open:notes/Untitled.md:current",
    ]);
  });

  it("propagates a coded binding failure without refreshing or opening", async () => {
    sendMock.mockRejectedValue(
      new Error("conflict (create_untitled_note): folder changed"),
    );

    const failure = await createUntitledNoteInFolder(
      "notes",
      services,
      refresh,
    ).then(
      () => null,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(
      "conflict (create_untitled_note): folder changed",
    );
    expect(events).toEqual([]);
  });
});
