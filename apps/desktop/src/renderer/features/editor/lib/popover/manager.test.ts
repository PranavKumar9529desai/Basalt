import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { HoverPopoverManager, type HoverPopoverDeps } from "./manager";
import { resolveSubpathSync } from "../wikilink-wasm";

vi.mock("../wikilink-wasm", () => ({
  resolveSubpathSync: vi.fn(() => null),
  scanNoteOutlineSync: vi.fn(() => ({ headings: [], blocks: [] })),
  scanDocumentItemsSync: vi.fn(() => ({ items: [] })),
}));

// jsdom has no layout; CodeMirror's reveal measurement needs these.
if (typeof Range !== "undefined") {
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  }
  if (!Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () =>
      ({
        bottom: 0,
        height: 0,
        left: 0,
        right: 0,
        top: 0,
        width: 0,
        x: 0,
        y: 0,
        toJSON: () => {},
      }) as DOMRect;
  }
}

describe("HoverPopoverManager", () => {
  let deps: HoverPopoverDeps;
  let manager: HoverPopoverManager;
  let anchorEl: HTMLSpanElement;

  beforeEach(() => {
    vi.useFakeTimers();
    anchorEl = document.createElement("span");
    anchorEl.textContent = "my link";
    document.body.appendChild(anchorEl);

    deps = {
      findLinkTarget: vi.fn(
        (target: string): { path: string; type?: "note" | "folder" } | undefined => {
          if (target === "FoundNote") {
            return { path: "FoundNote.md", type: "note" };
          }
          if (target === "docs/") {
            return { path: "docs", type: "folder" };
          }
          return undefined;
        },
      ),
      readFile: vi.fn(async () => "# Hello from FoundNote\nSome body text"),
      onOpenLink: vi.fn(),
    };

    manager = new HoverPopoverManager(deps);
  });

  afterEach(() => {
    manager.dismiss();
    anchorEl.remove();
    vi.useRealTimers();
  });

  it("mounts preview popover with document icon, title, and top/left: 0px", async () => {
    manager.show({
      target: "FoundNote",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    await vi.runAllTimersAsync();

    const popover = document.querySelector(".sat-hover-popover") as HTMLElement;
    expect(popover).not.toBeNull();
    expect(popover.style.top).toBe("0px");
    expect(popover.style.left).toBe("0px");
    expect(
      popover.querySelector(".cm-wikilink-preview-name")?.textContent,
    ).toBe("FoundNote");
    expect(popover.querySelector(".cm-wikilink-preview-icon")).not.toBeNull();
    expect(popover.querySelector(".cm-editor")).not.toBeNull();
  });

  it("renders open icon button in header and opens note on click", async () => {
    manager.show({
      target: "FoundNote",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    await vi.runAllTimersAsync();

    const popover = document.querySelector(".sat-hover-popover") as HTMLElement;
    const openBtn = popover.querySelector(
      ".cm-wikilink-preview-open",
    ) as HTMLButtonElement;
    expect(openBtn).not.toBeNull();
    expect(
      popover.querySelector(".cm-wikilink-preview-open-icon"),
    ).not.toBeNull();

    // Plain click opens note in active pane and dismisses popover
    openBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(deps.onOpenLink).toHaveBeenCalledWith("FoundNote", {
      mode: "current",
      subpath: undefined,
    });
    expect(document.querySelector(".sat-hover-popover")).toBeNull();
  });

  it("opens in a new tab on modifier-click, with its subpath", async () => {
    manager.show({
      target: "FoundNote",
      subpath: "Intro",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    await vi.runAllTimersAsync();

    const openBtn = document.querySelector(
      ".cm-wikilink-preview-open",
    ) as HTMLButtonElement;
    expect(openBtn).not.toBeNull();

    // Mod-click opens a new tab with the subpath.
    openBtn.dispatchEvent(
      new MouseEvent("click", { bubbles: true, ctrlKey: true }),
    );
    expect(deps.onOpenLink).toHaveBeenCalledWith("FoundNote", {
      mode: "tab",
      subpath: "Intro",
    });
    expect(document.querySelector(".sat-hover-popover")).toBeNull();
  });

  it("opens in a new tab on middle-click", async () => {
    manager.show({
      target: "FoundNote",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    await vi.runAllTimersAsync();

    const openBtn = document.querySelector(
      ".cm-wikilink-preview-open",
    ) as HTMLButtonElement;

    openBtn.dispatchEvent(
      new MouseEvent("auxclick", { bubbles: true, button: 1 }),
    );
    expect(deps.onOpenLink).toHaveBeenCalledWith("FoundNote", {
      mode: "tab",
      subpath: undefined,
    });
    expect(document.querySelector(".sat-hover-popover")).toBeNull();
  });

  it("renders subpath badge when subpath is provided", async () => {
    manager.show({
      target: "FoundNote",
      subpath: "Intro",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    await vi.runAllTimersAsync();

    const subpath = document.querySelector(".cm-wikilink-preview-subpath");
    expect(subpath?.textContent).toBe("#Intro");
  });

  it("reveals the subpath through the canonical resolver", async () => {
    vi.mocked(resolveSubpathSync).mockReturnValue({
      kind: "heading",
      from: 6,
      to: 20,
      label: "Intro",
      dedent: 0,
      marker: null,
      text: "",
    });
    manager.show({
      target: "FoundNote",
      subpath: "Intro",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    await vi.runAllTimersAsync();

    expect(resolveSubpathSync).toHaveBeenCalledWith(
      "# Hello from FoundNote\nSome body text",
      "Intro",
    );
    const editorDom = document.querySelector(".cm-editor") as HTMLElement;
    const child = EditorView.findFromDOM(editorDom);
    expect(child?.state.selection.main.head).toBe(6);
  });

  it("renders Note not found state when link target does not exist", async () => {
    manager.show({
      target: "MissingNote",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    await vi.runAllTimersAsync();

    const status = document.querySelector(".cm-wikilink-preview-status");
    expect(status?.textContent).toBe("Note not found");
  });

  it("shows a compact folder label for a folder link — no preview, no error", async () => {
    manager.show({
      target: "docs/",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    await vi.runAllTimersAsync();

    const popover = document.querySelector(".sat-hover-popover") as HTMLElement;
    expect(popover.classList.contains("cm-folder-link-popover")).toBe(true);
    expect(popover.querySelector(".cm-folder-link-badge")?.textContent).toBe(
      "Folder link",
    );
    expect(popover.querySelector(".cm-wikilink-preview-name")?.textContent).toBe(
      "docs",
    );
    // No body, no child editor, and never the "Note not found" error.
    expect(popover.querySelector(".cm-wikilink-preview-body")).toBeNull();
    expect(popover.querySelector(".cm-editor")).toBeNull();
    expect(popover.querySelector(".cm-wikilink-preview-status")).toBeNull();
    expect(deps.readFile).not.toHaveBeenCalled();
  });

  it("reveals the folder from the label and dismisses", async () => {
    manager.show({
      target: "docs/",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    await vi.runAllTimersAsync();

    const revealBtn = document.querySelector(
      ".cm-folder-link-popover .cm-wikilink-preview-open",
    ) as HTMLButtonElement;
    expect(revealBtn).not.toBeNull();
    revealBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(deps.onOpenLink).toHaveBeenCalledWith("docs/");
    expect(document.querySelector(".sat-hover-popover")).toBeNull();
  });

  it("mounts the hovered note as its own source: relative links and embeds resolve against it", async () => {
    const findLinkTarget = vi.fn(
      (
        target: string,
        sourcePath?: string,
      ): { path: string; type?: "note" | "folder" } | undefined => {
        if (target === "FoundNote") {
          return { path: "notes/FoundNote.md", type: "note" };
        }
        if (target === "Embedded" && sourcePath === "notes/FoundNote.md") {
          return { path: "notes/Embedded.md", type: "note" };
        }
        return undefined;
      },
    );
    deps.findLinkTarget = findLinkTarget;
    deps.readFile = vi.fn(async () => "[[Child]]\n\n![[Embedded]]");
    deps.readNoteText = vi.fn(async () => "# Embedded\n\nEmbedded body.");
    deps.openLinkFrom = vi.fn();
    manager = new HoverPopoverManager(deps);

    manager.show({
      target: "FoundNote",
      anchorEl,
      event: new MouseEvent("mouseover"),
      sourcePath: "notes/Host.md",
    });
    await vi.runAllTimersAsync();

    // The link is resolved from the note that wrote it…
    expect(findLinkTarget).toHaveBeenCalledWith("FoundNote", "notes/Host.md");
    // …and the preview body resolves as the hovered note, not the host tab.
    expect(findLinkTarget).toHaveBeenCalledWith("Child", "notes/FoundNote.md");
    expect(findLinkTarget).toHaveBeenCalledWith(
      "Embedded",
      "notes/FoundNote.md",
    );

    await vi.waitFor(() => {
      expect(
        document.querySelector(".cm-note-embed-body")?.textContent,
      ).toContain("Embedded body.");
    });

    // Clicking a relative link inside the hovered note opens it from that
    // note's folder, not the host tab's.
    const childLink = Array.from(
      document.querySelectorAll<HTMLElement>(".cm-live-wikilink"),
    ).find((el) => el.textContent?.includes("Child"));
    childLink?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
    );
    expect(deps.openLinkFrom).toHaveBeenCalledWith(
      "Child",
      "notes/FoundNote.md",
      expect.objectContaining({ mode: "current" }),
    );
  });

  it("dismisses after grace timer when leaving anchor and not entering popover", async () => {
    manager.show({
      target: "FoundNote",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    await vi.runAllTimersAsync();
    expect(document.querySelector(".sat-hover-popover")).not.toBeNull();

    manager.onLeave(anchorEl);
    vi.advanceTimersByTime(260);

    expect(document.querySelector(".sat-hover-popover")).toBeNull();
  });

  it("keeps popover alive when mouse moves into popover card during grace period", async () => {
    manager.show({
      target: "FoundNote",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    await vi.runAllTimersAsync();
    const popover = document.querySelector(".sat-hover-popover") as HTMLElement;
    expect(popover).not.toBeNull();

    // User moves cursor off the anchor
    manager.onLeave(anchorEl);

    // After 100ms (before 250ms grace expires), mouse enters the popover
    vi.advanceTimersByTime(100);
    popover.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));

    // Advance past grace timer expiration
    vi.advanceTimersByTime(200);
    expect(document.querySelector(".sat-hover-popover")).not.toBeNull();
  });

  it("aborts mount if pointer leaves before async readFile resolves", async () => {
    const { promise, resolve } = Promise.withResolvers<string>();
    deps.readFile = vi.fn(() => promise);

    manager.show({
      target: "FoundNote",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    // Pointer leaves immediately before file read finishes
    manager.onLeave(anchorEl);

    // File read finishes now
    resolve("# Some late content");
    await vi.runAllTimersAsync();

    // Popover must NOT have mounted
    expect(document.querySelector(".sat-hover-popover")).toBeNull();
  });

  it("pushes and pops an isolated keybinding scope for Escape handling", async () => {
    let escapeHandler: (() => boolean) | undefined;
    const fakeScope = {
      register: vi.fn((key: string, handler: () => boolean) => {
        if (key === "Escape") escapeHandler = handler;
      }),
    };
    deps.keybindingService = {
      pushScope: vi.fn(() => fakeScope),
      popScope: vi.fn(),
    } as unknown as HoverPopoverDeps["keybindingService"];

    manager = new HoverPopoverManager(deps);
    manager.show({
      target: "FoundNote",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    await vi.runAllTimersAsync();
    expect(deps.keybindingService?.pushScope).toHaveBeenCalledWith(
      undefined,
      "hover-popover",
      true,
    );
    expect(escapeHandler).not.toBeNull();

    // Trigger escape
    escapeHandler!();
    expect(deps.keybindingService?.popScope).toHaveBeenCalledWith(fakeScope);
    expect(document.querySelector(".sat-hover-popover")).toBeNull();
  });
});
