import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HoverPopoverManager, type HoverPopoverDeps } from "./hoverPopover";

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
      findLinkTarget: vi.fn((target: string) => {
        if (target === "FoundNote") {
          return { path: "FoundNote.md", type: "note" };
        }
        return undefined;
      }),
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

  it("mounts preview popover with document icon and title", async () => {
    manager.show({
      target: "FoundNote",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    // Await async readFile resolution
    await vi.runAllTimersAsync();

    const popover = document.querySelector(".sat-hover-popover");
    expect(popover).not.toBeNull();
    expect(popover?.querySelector(".cm-wikilink-preview-name")?.textContent).toBe(
      "FoundNote",
    );
    expect(popover?.querySelector(".cm-wikilink-preview-icon")).not.toBeNull();
    expect(popover?.querySelector(".cm-editor")).not.toBeNull();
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

  it("dismisses immediately on Escape key", async () => {
    manager.show({
      target: "FoundNote",
      anchorEl,
      event: new MouseEvent("mouseover"),
    });

    await vi.runAllTimersAsync();
    expect(document.querySelector(".sat-hover-popover")).not.toBeNull();

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(document.querySelector(".sat-hover-popover")).toBeNull();
  });
});
