// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  mountDockRecentFiles,
  type RecentFilesViewsLike,
} from "./DockRecentFiles.native";

function rowSurface(li: Element | null): HTMLElement | null {
  return li?.querySelector<HTMLElement>("[data-recent-row]") ?? null;
}

describe("native DockRecentFiles", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("renders rows, opens/removes/clears, tracks active path, and disposes", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const opened: string[] = [];
    const removed: string[] = [];
    let cleared = 0;
    const handle = mountDockRecentFiles(container, {
      paths: ["notes/new.md", "folder://x", "view://graph", "old.md"],
      activePath: "notes/new.md",
      onOpenNote: (path) => opened.push(path),
      onRemove: (path) => removed.push(path),
      onClear: () => {
        cleared += 1;
      },
    });

    expect(container.textContent).toContain("Recent files");
    const rows = container.querySelectorAll<HTMLLIElement>("li[role='listitem']");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("new");
    expect(rows[0]!.textContent).not.toContain("notes");
    expect(
      rowSurface(rows[0]!)?.classList.contains("bg-[var(--sat-wash-active)]"),
    ).toBe(true);
    expect(container.querySelector("[data-testid='recents-count']")).toBeNull();

    rows[0]!.querySelector<HTMLButtonElement>("[data-recent-action='open']")!.click();
    expect(opened).toEqual(["notes/new.md"]);
    rows[0]!.querySelector<HTMLButtonElement>("[data-recent-action='remove']")!.click();
    expect(removed).toEqual(["notes/new.md"]);
    container.querySelector<HTMLButtonElement>("[aria-label='Clear recent files']")!.click();
    expect(cleared).toBe(1);

    handle.update({ paths: ["old.md", "notes/second.md"], activePath: "old.md" });
    const updatedRows = container.querySelectorAll<HTMLLIElement>("li[role='listitem']");
    expect(updatedRows[0]!.textContent).toContain("old");
    expect(
      rowSurface(updatedRows[0]!)?.classList.contains("bg-[var(--sat-wash-active)]"),
    ).toBe(true);

    handle.update({ paths: [] });
    expect(container.textContent).toContain("Recent files");
    expect(container.textContent).toContain("No recent files");
    expect(
      container.querySelector("[aria-label='Clear recent files']"),
    ).toBeNull();

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

  it("shows folder context only for colliding titles with the shortest unique tail", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountDockRecentFiles(container, {
      paths: [
        "projects/notes/Meeting.md",
        "archive/notes/Meeting.md",
        "Meeting.md",
        "misc/Solo.md",
      ],
      onOpenNote: () => {},
      onRemove: () => {},
      onClear: () => {},
    });

    const rows = Array.from(
      container.querySelectorAll<HTMLElement>("[data-recent-row]"),
    );
    expect(rows[0]!.textContent).toContain("Meeting");
    expect(rows[0]!.textContent).toContain("projects/notes");
    expect(rows[1]!.textContent).toContain("Meeting");
    expect(rows[1]!.textContent).toContain("archive/notes");
    expect(rows[2]!.textContent).toBe("Meeting");
    expect(rows[3]!.textContent).toBe("Solo");
    const context = Array.from(rows[0]!.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("projects/notes"),
    );
    expect(context?.className).not.toContain("group-focus-within:opacity-0");

    handle.destroy();
  });

  it("uses registered view glyphs for recent files", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const views = {
      viewTypeForPath: vi.fn((path: string) =>
        path.endsWith(".canvas") ? "canvas" : "markdown",
      ),
      get: vi.fn((type: string) => ({
        glyph: type === "canvas" ? "layout-dashboard" : "file-text",
      })),
    } as unknown as RecentFilesViewsLike;
    const handle = mountDockRecentFiles(container, {
      paths: ["boards/plan.canvas", "notes/a.md"],
      views,
      onOpenNote: () => {},
      onRemove: () => {},
      onClear: () => {},
    });

    const rows = Array.from(
      container.querySelectorAll<HTMLElement>("[data-recent-row]"),
    );
    expect(views.viewTypeForPath).toHaveBeenCalledWith("boards/plan.canvas");
    expect(views.get).toHaveBeenCalledWith("canvas");
    const canvasIcon = rows[0]!.querySelector("svg");
    const markdownIcon = rows[1]!.querySelector("svg");
    expect(canvasIcon).not.toBeNull();
    expect(markdownIcon).not.toBeNull();
    expect(canvasIcon!.innerHTML).not.toBe(markdownIcon!.innerHTML);

    handle.destroy();
  });

  it("animates recent rows when positions change, and respects reduced motion", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountDockRecentFiles(container, {
      paths: ["notes/a.md", "notes/b.md"],
      onOpenNote: () => {},
      onRemove: () => {},
      onClear: () => {},
    });

    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        const match = /translateY\((-?\d+(?:\.\d+)?)px\)/.exec(
          this.style.transform,
        );
        if (this.tagName === "LI" && match) {
          const top = Number.parseFloat(match[1]!);
          return {
            top,
            bottom: top + 28,
            left: 0,
            right: 200,
            width: 200,
            height: 28,
            x: 0,
            y: top,
            toJSON: () => ({}),
          } as DOMRect;
        }
        return {
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect;
      });

    const animations: Array<{
      element: Element;
      frames: Keyframe[];
      options: KeyframeAnimationOptions;
    }> = [];
    const originalAnimate = Object.getOwnPropertyDescriptor(
      Element.prototype,
      "animate",
    );
    Object.defineProperty(Element.prototype, "animate", {
      configurable: true,
      writable: true,
      value(
        this: Element,
        frames: Keyframe[],
        options: KeyframeAnimationOptions,
      ) {
        animations.push({ element: this, frames, options });
        return {
          finished: Promise.resolve(),
          cancel: vi.fn(),
          finish: vi.fn(),
        } as unknown as Animation;
      },
    });
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
    }) as unknown as typeof window.matchMedia;

    try {
      handle.update({
        paths: ["notes/c.md", "notes/a.md", "notes/b.md"],
      });

      const byPath = new Map(
        animations.map((entry) => [
          (entry.element as HTMLElement).dataset.recentPath,
          entry,
        ]),
      );
      expect(byPath.has("notes/c.md")).toBe(false);
      expect(byPath.get("notes/a.md")?.frames).toEqual([
        expect.objectContaining({ translate: "0px -29px" }),
        { translate: "0px 0px" },
      ]);
      expect(byPath.get("notes/b.md")?.frames).toEqual([
        expect.objectContaining({ translate: "0px -29px" }),
        { translate: "0px 0px" },
      ]);
      expect(byPath.get("notes/a.md")?.options.duration).toBe(140);

      animations.length = 0;
      window.matchMedia = vi.fn().mockReturnValue({
        matches: true,
      }) as unknown as typeof window.matchMedia;
      handle.update({ paths: ["notes/b.md", "notes/c.md", "notes/a.md"] });
      expect(animations).toHaveLength(0);
    } finally {
      rectSpy.mockRestore();
      if (originalAnimate) {
        Object.defineProperty(Element.prototype, "animate", originalAnimate);
      } else {
        delete (Element.prototype as unknown as { animate?: unknown }).animate;
      }
      window.matchMedia = originalMatchMedia;
      handle.destroy();
    }
  });

  it("virtualizes long lists, moves keyboard focus, and exposes context actions", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const opened: string[] = [];
    const removed: string[] = [];
    const paths = Array.from({ length: 120 }, (_, i) => `notes/file-${i}.md`);
    const handle = mountDockRecentFiles(container, {
      paths,
      onOpenNote: (path) => opened.push(path),
      onRemove: (path) => removed.push(path),
      onClear: () => {},
    });

    const mounted = Array.from(
      container.querySelectorAll<HTMLButtonElement>("[data-recent-row-action='true']"),
    );
    expect(mounted.length).toBeGreaterThan(0);
    expect(mounted.length).toBeLessThan(70);
    mounted[0]!.focus();
    mounted[0]!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    expect(document.activeElement).toBe(mounted[1]);

    const row = container.querySelector<HTMLElement>("li[data-recent-path]");
    row!.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 12, clientY: 14 }),
    );
    const menu = document.querySelector<HTMLElement>(
      "[data-slot='context-menu-content']",
    );
    expect(menu?.textContent).toContain("Remove from recent files");
    const removeItem = Array.from(menu?.children ?? []).find((item) =>
      item.textContent?.includes("Remove from recent files"),
    ) as HTMLElement | undefined;
    removeItem?.click();
    expect(removed[0]).toBe(row!.dataset.recentPath);

    const reloaded = container.querySelector<HTMLButtonElement>(
      "[data-recent-row-action='true']",
    );
    reloaded!.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 5, clientY: 6 }),
    );
    const openMenu = document.querySelector<HTMLElement>(
      "[data-slot='context-menu-content']",
    );
    const openItem = Array.from(openMenu?.children ?? []).find((item) =>
      item.textContent?.trim() === "Open",
    ) as HTMLElement | undefined;
    openItem?.click();
    expect(opened.length).toBeGreaterThan(0);

    handle.destroy();
    expect(document.querySelector("[data-slot='context-menu-content']")).toBeNull();
  });
});
