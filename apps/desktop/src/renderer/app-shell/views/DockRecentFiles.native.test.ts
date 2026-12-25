// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { mountDockRecentFiles } from "./DockRecentFiles.native";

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

    const rows = container.querySelectorAll<HTMLLIElement>("li[role='listitem']");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("new");
    expect(rows[0]!.textContent).toContain("notes");
    expect(rows[0]!.classList.contains("bg-[var(--sat-surface-2)]")).toBe(true);
    expect(container.querySelector("[data-testid='recents-count']")?.textContent).toBe("2");

    rows[0]!.querySelector<HTMLButtonElement>("[data-recent-action='open']")!.click();
    expect(opened).toEqual(["notes/new.md"]);
    rows[0]!.querySelector<HTMLButtonElement>("[data-recent-action='remove']")!.click();
    expect(removed).toEqual(["notes/new.md"]);
    container.querySelector<HTMLButtonElement>("[aria-label='Clear recent files']")!.click();
    expect(cleared).toBe(1);

    handle.update({ paths: ["old.md", "notes/second.md"], activePath: "old.md" });
    const updatedRows = container.querySelectorAll<HTMLLIElement>("li[role='listitem']");
    expect(updatedRows[0]!.textContent).toContain("old");
    expect(updatedRows[0]!.classList.contains("bg-[var(--sat-surface-2)]")).toBe(true);

    handle.update({ paths: [] });
    expect(container.querySelector("[data-testid='recents-count']")?.textContent).toBe("0");
    expect(container.textContent).toContain("No recent files");
    expect(
      container.querySelector("[aria-label='Clear recent files']"),
    ).toBeNull();

    handle.destroy();
    expect(container.children).toHaveLength(0);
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
