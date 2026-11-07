import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HoverPopoverManager, type HoverPopoverDeps } from "./manager";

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
      split: false,
      subpath: undefined,
    });
    expect(document.querySelector(".sat-hover-popover")).toBeNull();
  });

  it("supports modifier-click and middle-click to open in split", async () => {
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

    // Ctrl-click opens in split with subpath
    openBtn.dispatchEvent(
      new MouseEvent("click", { bubbles: true, ctrlKey: true }),
    );
    expect(deps.onOpenLink).toHaveBeenCalledWith("FoundNote", {
      split: true,
      subpath: "Intro",
    });
    expect(document.querySelector(".sat-hover-popover")).toBeNull();
  });

  it("supports auxclick button 1 (middle-click) to open in split", async () => {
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
      split: true,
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
