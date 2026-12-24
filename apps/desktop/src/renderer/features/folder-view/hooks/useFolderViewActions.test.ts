import { createRequire } from "node:module";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

interface JsdomWindowLike {
  document: Document;
  navigator: Navigator;
  HTMLElement: typeof HTMLElement;
  Element: typeof Element;
  Node: typeof Node;
  Event: typeof Event;
  MouseEvent: typeof MouseEvent;
  KeyboardEvent: typeof KeyboardEvent;
}
const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
  JSDOM: new (
    html: string,
    options: { url: string },
  ) => { window: JsdomWindowLike };
};
const jsdomWindow = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
}).window;
for (const [name, value] of Object.entries({
  window: jsdomWindow,
  document: jsdomWindow.document,
  navigator: jsdomWindow.navigator,
  HTMLElement: jsdomWindow.HTMLElement,
  Element: jsdomWindow.Element,
  Node: jsdomWindow.Node,
  Event: jsdomWindow.Event,
  MouseEvent: jsdomWindow.MouseEvent,
  KeyboardEvent: jsdomWindow.KeyboardEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
  });
}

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
vi.mock("@workspace/views/react", () => ({
  useViewServices: () => undefined,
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

type ActionsModule = typeof import("./useFolderViewActions");
type Services = Parameters<ActionsModule["createUntitledNoteInFolder"]>[1];

let createUntitledNoteInFolder: ActionsModule["createUntitledNoteInFolder"];

beforeAll(async () => {
  createUntitledNoteInFolder = (await import("./useFolderViewActions"))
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
