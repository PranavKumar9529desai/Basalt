// @vitest-environment jsdom
/**
 * Proof-slice agent & lifecycle verification for the native imperative
 * Folder View (T41 / #640): Vanilla TS + signals over folder endpoints,
 * toolbar/search/layout agent actions, selection move picker, New inline
 * folder creation, entry menu, previews, and clean disposal.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import type { ViewServices } from "@workspace/app-api";
import { createEndpointTables } from "@workspace/platform";
import type {
  FolderViewEntry,
  FolderViewResult,
  FolderViewState,
} from "../../types";
import { mountFolderView, type FolderViewHandle } from "./folderView";

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function accessibleName(el: Element): string {
  const label = el.getAttribute("aria-label");
  if (label) return label;
  return (el.textContent ?? "").trim();
}

function queryAllByRole(role: string): HTMLElement[] {
  if (role === "button") {
    return Array.from(
      document.querySelectorAll<HTMLElement>('button, [role="button"]'),
    );
  }
  if (role === "textbox") {
    return Array.from(
      document.querySelectorAll<HTMLElement>(
        'input:not([type="button"]):not([type="checkbox"]):not([type="radio"]), textarea, [role="textbox"]',
      ),
    );
  }
  return Array.from(document.querySelectorAll<HTMLElement>(`[role="${role}"]`));
}

function queryByRole(role: string, name?: string): HTMLElement | null {
  return (
    queryAllByRole(role).find(
      (el) => name === undefined || accessibleName(el) === name,
    ) ?? null
  );
}

function getByRole(role: string, name?: string): HTMLElement {
  const el = queryByRole(role, name);
  if (!el) throw new Error(`Missing role=${role} name=${name ?? ""}`);
  return el;
}

async function findByRole(role: string, name?: string): Promise<HTMLElement> {
  const deadline = Date.now() + 2000;
  for (;;) {
    const el = queryByRole(role, name);
    if (el) return el;
    if (Date.now() >= deadline) {
      throw new Error(`Missing role=${role} name=${name ?? ""}`);
    }
    await sleep(10);
  }
}

function queryByText(text: string): HTMLElement | null {
  const all = Array.from(document.querySelectorAll<HTMLElement>("*"));
  const leaf = all.find(
    (el) =>
      el.textContent?.trim() === text &&
      !Array.from(el.children).some(
        (child) => child.textContent?.trim() === text,
      ),
  );
  return leaf ?? all.find((el) => el.textContent?.trim() === text) ?? null;
}

function getByText(text: string): HTMLElement {
  const el = queryByText(text);
  if (!el) throw new Error(`Missing text=${text}`);
  return el;
}

function getByLabelText(label: string): HTMLElement {
  const el =
    document.querySelector<HTMLElement>(`[aria-label="${label}"]`) ??
    (Array.from(document.querySelectorAll("label")).find(
      (item) => item.textContent?.trim() === label,
    )?.control as HTMLElement | null);
  if (!el) throw new Error(`Missing label=${label}`);
  return el;
}

async function waitUntil(run: () => unknown, timeout = 2000): Promise<void> {
  const deadline = Date.now() + timeout;
  let lastError: unknown;
  for (;;) {
    try {
      await run();
      return;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() >= deadline) throw lastError;
    await sleep(10);
  }
}

function click(el: Element, init?: MouseEventInit): void {
  el.dispatchEvent(
    new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      ...init,
    }),
  );
}

function setInputValue(el: Element, value: string): void {
  const input = el as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function keyDown(el: Element, key: string): void {
  el.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
  );
}

if (typeof HTMLElement.prototype.showPopover !== "function") {
  HTMLElement.prototype.showPopover = function () {
    this.setAttribute("open", "");
  };
}
if (typeof HTMLElement.prototype.hidePopover !== "function") {
  HTMLElement.prototype.hidePopover = function () {
    this.removeAttribute("open");
  };
}
if (typeof Element.prototype.getAnimations !== "function") {
  Element.prototype.getAnimations = () => [];
}
if (!document.querySelector("style[data-basalt-popover-stub]")) {
  const style = document.createElement("style");
  style.setAttribute("data-basalt-popover-stub", "");
  style.textContent = "[popover][data-open] { display: block !important }";
  document.head.append(style);
}

const {
  runMock,
  patchMock,
  resetMock,
  movePathsMock,
  renameNoteMock,
  trashPathsMock,
  duplicateFileMock,
  createNoteMock,
  createFolderMock,
} = vi.hoisted(() => ({
  runMock: vi.fn(),
  patchMock: vi.fn(),
  resetMock: vi.fn(),
  movePathsMock: vi.fn(),
  renameNoteMock: vi.fn(),
  trashPathsMock: vi.fn(),
  duplicateFileMock: vi.fn(),
  createNoteMock: vi.fn(),
  createFolderMock: vi.fn(),
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...original,
    sendDirectCommand: async (
      command: string,
      args?: Record<string, unknown>,
    ) => {
      if (command === "rename_note" || command === "rename_path") {
        return renameNoteMock(args);
      }
      if (command === "duplicate_file") return duplicateFileMock(args);
      if (command === "host_trash_paths") {
        return trashPathsMock((args?.paths as string[]) ?? []);
      }
      throw new Error(`unexpected direct command in test: ${command}`);
    },
    trashPaths: (paths: string[]) =>
      trashPathsMock(paths).then(() => ({ success: true })),
    createEndpointTables: (transport: never) => {
      const base = original.createEndpointTables(transport);
      return {
        ...base,
        hostCommands: {
          ...base.hostCommands,
          host_trash_paths: (args: { paths: string[] }) =>
            trashPathsMock(args.paths).then(() => ({
              ok: true,
              value: { success: true },
            })),
        },
        queries: {
          ...base.queries,
          run_folder_view_window: (args: unknown) =>
            runMock(args).then((value: unknown) => ({ ok: true, value })),
          patch_folder_view: (args: unknown) =>
            patchMock(args).then((value: unknown) => ({ ok: true, value })),
          reset_folder_view: (args: unknown) =>
            resetMock(args).then((value: unknown) => ({ ok: true, value })),
          move_paths: (args: unknown) =>
            movePathsMock(args).then(() => ({
              ok: true,
              value: { success: true },
            })),
          rename_note: (args: unknown) =>
            renameNoteMock(args).then(() => ({ ok: true, value: {} })),
          rename_path: (args: unknown) =>
            renameNoteMock(args).then(() => ({ ok: true, value: {} })),
          duplicate_file: (args: unknown) =>
            duplicateFileMock(args).then((value: unknown) => ({
              ok: true,
              value,
            })),
          create_untitled_note: (args: unknown) =>
            createNoteMock(args).then((value: unknown) => ({
              ok: true,
              value,
            })),
          create_folder: (args: unknown) =>
            createFolderMock(args).then((value: unknown) => ({
              ok: true,
              value,
            })),
        },
      };
    },
  };
});

function defaultState(): FolderViewState {
  return {
    version: 1,
    layout: "cards",
    sort: { field: "name", direction: "asc" },
    folders_first: true,
    manual_order: [],
  };
}

const ALL_ENTRIES: FolderViewEntry[] = [
  {
    path: "projects/sub",
    name: "sub",
    is_folder: true,
    kind: "folder",
    extension: null,
    modified_ms: 1_700_000_000_000,
    created_ms: null,
    size_bytes: null,
    child_count: 2,
    preview_children: ["projects/sub/z.md"],
  },
  {
    path: "projects/alpha.md",
    name: "alpha",
    is_folder: false,
    kind: "note",
    extension: "md",
    modified_ms: 1_700_000_100_000,
    created_ms: null,
    size_bytes: 42,
  },
  {
    path: "projects/beta.md",
    name: "beta",
    is_folder: false,
    kind: "note",
    extension: "md",
    modified_ms: 1_700_000_200_000,
    created_ms: null,
    size_bytes: 42,
  },
  {
    path: "projects/report.pdf",
    name: "report.pdf",
    is_folder: false,
    kind: "asset",
    extension: "pdf",
    modified_ms: 1_700_000_300_000,
    created_ms: null,
    size_bytes: 2048,
  },
];

let state: FolderViewState;

function resultFor(args: {
  search?: string | null;
  offset?: number;
  count?: number;
}): FolderViewResult {
  const search = (args.search ?? "").trim().toLowerCase();
  const filtered = search
    ? ALL_ENTRIES.filter(
        (entry) =>
          entry.name.toLowerCase().includes(search) ||
          entry.path.toLowerCase().includes(search),
      )
    : ALL_ENTRIES;
  const offset = args.offset ?? 0;
  const count = args.count ?? 120;
  return {
    folder_path: "projects",
    display_name: "projects",
    state: {
      ...state,
      sort: { ...state.sort },
      manual_order: [...state.manual_order],
    },
    items: filtered.slice(offset, offset + count),
    total_count: filtered.length,
    offset,
    has_more: offset + count < filtered.length,
  };
}

describe("native FolderView proof slice", () => {
  const openNote = vi.fn();
  const refreshVaultTree = vi.fn(async () => undefined);
  const showNotice = vi.fn();
  const revealFolder = vi.fn();
  const readPreviewText = vi.fn(async (path: string) =>
    path === "projects/alpha.md" ? "# Alpha preview body" : "",
  );
  let container: HTMLDivElement;
  let handle: FolderViewHandle | null = null;
  let viewServices: ViewServices;

  beforeEach(() => {
    state = defaultState();
    runMock.mockReset();
    runMock.mockImplementation(async (args) => resultFor(args));
    patchMock.mockReset();
    patchMock.mockImplementation(
      async (args: {
        layout?: FolderViewState["layout"];
        sort?: FolderViewState["sort"];
        folders_first?: boolean;
        manual_order?: string[];
        search?: string;
        offset?: number;
        count?: number;
      }) => {
        if (args.layout) state = { ...state, layout: args.layout };
        if (args.sort) state = { ...state, sort: args.sort };
        if (args.folders_first !== undefined) {
          state = { ...state, folders_first: args.folders_first };
        }
        if (args.manual_order)
          state = { ...state, manual_order: args.manual_order };
        return resultFor(args);
      },
    );
    resetMock.mockReset();
    resetMock.mockImplementation(async () => {
      state = defaultState();
      return resultFor({});
    });
    movePathsMock.mockReset();
    movePathsMock.mockResolvedValue(undefined);
    renameNoteMock.mockReset();
    renameNoteMock.mockResolvedValue({});
    trashPathsMock.mockReset();
    trashPathsMock.mockResolvedValue({ success: true });
    duplicateFileMock.mockReset();
    duplicateFileMock.mockResolvedValue({ path: "projects/report copy.pdf" });
    createNoteMock.mockReset();
    createNoteMock.mockResolvedValue({
      path: "projects/Untitled.md",
      name: "Untitled",
    });
    createFolderMock.mockReset();
    createFolderMock.mockResolvedValue({});
    openNote.mockReset();
    refreshVaultTree.mockReset();
    showNotice.mockReset();
    revealFolder.mockReset();
    readPreviewText.mockClear();
    viewServices = {
      endpoints: createEndpointTables({} as never),
      openNote,
      refreshVaultTree,
      showNotice,
      revealFolder,
      listFolders: () => ["projects", "projects/sub"],
      readPreviewText,
    } as unknown as ViewServices;
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    handle?.destroy();
    handle = null;
    container.remove();
    document.body.innerHTML = "";
  });

  function mount(): FolderViewHandle {
    handle = mountFolderView({
      container,
      leafId: "leaf-1",
      tab: { id: "tab-1", path: "folder://projects" },
      services: viewServices,
    });
    return handle;
  }

  it("exposes toolbar agent actions, lazy previews, and disposes cleanly", async () => {
    const agent = createAgent({ allow: () => true });
    mount();
    await waitUntil(() => expect(getByText("alpha")).not.toBeNull());
    await waitUntil(() =>
      expect(container.querySelector(".cm-editor")).not.toBeNull(),
    );

    const toolbar = container.querySelector<HTMLElement>(
      "[data-folder-toolbar]",
    );
    expect(toolbar).not.toBeNull();
    expect(
      toolbar!.querySelector("[data-basalt-leaf-title]")?.textContent,
    ).toBe("projects");
    expect(toolbar!.querySelector("[data-basalt-leaf-path]")).not.toBeNull();
    expect(toolbar!.textContent).not.toMatch(/\b\d+\s+items?\b/);
    expect(toolbar!.textContent).not.toContain("Vault");

    const snapshot = agent.snapshot();
    const searchToggle = snapshot.find(
      (entry) => entry.label === "Search this folder",
    );
    expect(searchToggle?.component).toBe("toggle");
    const searchResult = await agent.act({
      steps: [{ ref: searchToggle!.ref, action: "setPressed", args: [true] }],
    });
    expect(searchResult.ok).toBe(true);

    const searchInput = agent
      .snapshot()
      .find((entry) => entry.label === "Search in folder");
    expect(searchInput?.component).toBe("input");
    const valueResult = await agent.act({
      steps: [{ ref: searchInput!.ref, action: "setValue", args: ["alp"] }],
    });
    expect(valueResult.ok).toBe(true);
    await waitUntil(
      () =>
        expect(runMock).toHaveBeenCalledWith(
          expect.objectContaining({ search: "alp" }),
        ),
      3000,
    );
    await waitUntil(() => expect(queryByText("beta")).toBeNull());

    const layout = agent.snapshot().find((entry) => entry.label === "Layout");
    expect(layout?.component).toBe("segmented-control");
    const layoutButtons = [
      ...container.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    ];
    expect(layoutButtons.map((button) => button.textContent)).toEqual([
      "Cards",
      "List",
    ]);
    expect(layoutButtons.every((button) => button.querySelector("svg"))).toBe(
      true,
    );
    const layoutRoot = layoutButtons[0]?.parentElement;
    expect(layoutRoot?.className).toContain("rounded-");
    expect(layoutRoot?.firstElementChild?.className).toContain(
      "pointer-events-none",
    );
    const layoutResult = await agent.act({
      steps: [{ ref: layout!.ref, action: "setValue", args: ["list"] }],
    });
    expect(layoutResult.ok).toBe(true);
    expect(patchMock).toHaveBeenCalledWith(
      expect.objectContaining({ path: "projects", layout: "list", count: 0 }),
    );
    await waitUntil(() =>
      expect(
        container.querySelector('[data-row-path="projects/alpha.md"]'),
      ).not.toBeNull(),
    );

    handle!.destroy();
    handle = null;
    expect(container.childElementCount).toBe(0);
    expect(document.querySelector(".cm-editor")).toBeNull();
  });

  it("creates notes/folders from the New menu and moves selected rows via the picker", async () => {
    mount();
    await waitUntil(() => expect(getByText("alpha")).not.toBeNull());

    click(getByRole("button", "New item"));
    const newNote = await findByRole("button", "New note");
    click(newNote);
    await waitUntil(() =>
      expect(createNoteMock).toHaveBeenCalledWith({ parent: "projects" }),
    );

    click(getByRole("button", "New item"));
    click(await findByRole("button", "New folder"));
    const folderInput = getByLabelText("Folder name");
    setInputValue(folderInput, "Ideas");
    click(getByRole("button", "Create"));
    await waitUntil(() =>
      expect(createFolderMock).toHaveBeenCalledWith({
        name: "Ideas",
        parent: "projects",
      }),
    );

    const alphaSurface = container.querySelector(
      '[data-note-card="projects/alpha.md"] [data-card-surface]',
    ) as HTMLElement;
    click(alphaSurface, { ctrlKey: true });
    await waitUntil(() => expect(getByText("1 selected")).not.toBeNull());

    click(getByRole("button", "Move to…"));
    const listbox = await findByRole("listbox", "Destination folders");
    const target = Array.from(
      listbox.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    ).find((option) => option.textContent?.includes("projects/sub"));
    expect(target).toBeDefined();
    click(target!);
    await waitUntil(() =>
      expect(movePathsMock).toHaveBeenCalledWith({
        source_paths: ["projects/alpha.md"],
        destination_rel_path: "projects/sub",
      }),
    );
    await waitUntil(() => expect(queryByText("1 selected")).toBeNull());
  });

  it("opens entry move menu and cleans up an open dialog on view disposal", async () => {
    mount();
    await waitUntil(() => expect(getByText("report.pdf")).not.toBeNull());

    click(getByRole("button", "Actions for report.pdf"));
    click(await findByRole("menuitem", "Move to…"));
    await waitUntil(() =>
      expect(
        document.querySelector('[data-folder-move-view="true"]'),
      ).not.toBeNull(),
    );

    const alphaSurface = container.querySelector(
      '[data-note-card="projects/alpha.md"] [data-card-surface]',
    ) as HTMLElement;
    click(alphaSurface, { ctrlKey: true });
    keyDown(alphaSurface, "F2");
    const input = await findByRole("textbox", "New name");
    expect((input as HTMLInputElement).value).toBe("alpha");
    setInputValue(input, "alpha-v2");
    click(getByRole("button", "Rename"));
    await waitUntil(() =>
      expect(renameNoteMock).toHaveBeenCalledWith({
        path: "projects/alpha.md",
        new_name: "alpha-v2",
      }),
    );

    keyDown(alphaSurface, "F2");
    expect(await findByRole("dialog")).not.toBeNull();
    handle!.destroy();
    handle = null;
    expect(queryByRole("dialog")).toBeNull();
    expect(document.querySelector('[data-folder-move-view="true"]')).toBeNull();
  });
});
