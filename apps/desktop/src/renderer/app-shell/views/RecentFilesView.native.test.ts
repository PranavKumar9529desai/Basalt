// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { mountRecentFilesView } from "./RecentFilesView.native";

class FakeRecents {
  paths: readonly string[];
  listeners = new Set<() => void>();
  clears = 0;
  constructor(paths: readonly string[]) {
    this.paths = paths;
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  clearRecents(): void {
    this.clears += 1;
    this.paths = [];
    this.notify();
  }
  removeRecent(path: string): void {
    this.paths = this.paths.filter((item) => item !== path);
    this.notify();
  }
  setPaths(paths: readonly string[]): void {
    this.paths = paths;
    this.notify();
  }
  notify(): void {
    for (const listener of Array.from(this.listeners)) listener();
  }
}

class FakeLeaf {
  visible: boolean;
  listener: (() => void) | null = null;
  unsubscribed = 0;
  constructor(visible: boolean) {
    this.visible = visible;
  }
  isVisible(): boolean {
    return this.visible;
  }
  onDidChangeVisibility(listener: () => void): () => void {
    this.listener = listener;
    return () => {
      this.unsubscribed += 1;
      this.listener = null;
    };
  }
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.listener?.();
  }
}

class FakeEvents {
  handlers = new Map<string, Set<(payload?: unknown) => void>>();
  on(topic: string, listener: (payload?: unknown) => void): () => void {
    let set = this.handlers.get(topic);
    if (!set) this.handlers.set(topic, (set = new Set()));
    set.add(listener);
    return () => set!.delete(listener);
  }
  emit(topic: string): void {
    for (const handler of this.handlers.get(topic) ?? []) handler();
  }
}

function setup() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const recents = new FakeRecents(["notes/a.md", "notes/b.md"]);
  const leaf = new FakeLeaf(false);
  const events = new FakeEvents();
  let activePath = "notes/a.md";
  const app = {
    recents,
    events,
    workspace: {
      getActiveNote: () => (activePath ? { path: activePath } : null),
    },
  };
  const opened: string[] = [];
  const handle = mountRecentFilesView(container, {
    leaf,
    app,
    onOpenNote: (path) => opened.push(path),
  });
  return {
    container,
    recents,
    leaf,
    events,
    opened,
    handle,
    setActivePath(path: string) {
      activePath = path;
      events.emit("workspace:active-note-changed");
    },
  };
}

describe("native RecentFilesView", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("gates subscriptions on leaf visibility and refreshes on store/event changes", () => {
    const harness = setup();
    expect(harness.recents.listeners.size).toBe(0);
    expect(harness.container.querySelectorAll("li").length).toBe(0);

    harness.leaf.setVisible(true);
    expect(harness.recents.listeners.size).toBe(1);
    expect(harness.container.querySelectorAll("li").length).toBe(2);
    const activeRow = (li: Element | undefined) =>
      li?.querySelector("[data-recent-row]")?.classList.contains(
        "bg-[var(--sat-wash-active)]",
      );
    const rows = harness.container.querySelectorAll<HTMLLIElement>("li");
    expect(activeRow(rows[0])).toBe(true);

    harness.setActivePath("notes/b.md");
    expect(activeRow(rows[0])).toBe(false);
    expect(activeRow(rows[1])).toBe(true);

    harness.recents.setPaths(["notes/c.md"]);
    expect(harness.container.querySelectorAll("li").length).toBe(1);
    expect(harness.container.textContent).toContain("c");
    harness.container
      .querySelector<HTMLButtonElement>("[data-recent-action='open']")!
      .click();
    expect(harness.opened).toEqual(["notes/c.md"]);

    harness.leaf.setVisible(false);
    expect(harness.recents.listeners.size).toBe(0);
    expect(harness.events.handlers.get("workspace:active-note-changed")?.size ?? 0).toBe(0);
    expect(harness.container.querySelectorAll("li").length).toBe(0);

    harness.leaf.setVisible(true);
    expect(harness.recents.listeners.size).toBe(1);
    harness.recents.clearRecents();
    expect(harness.container.textContent).toContain("No recent files");

    harness.handle.destroy();
    expect(harness.recents.listeners.size).toBe(0);
    expect(harness.container.children).toHaveLength(0);
  });
});
