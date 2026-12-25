// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  mountGraphNodeMenu as mountGraphContextMenu,
  type GraphMenuTarget,
} from "./graphNodeMenu";

beforeAll(() => {
  if (!Element.prototype.getAnimations) {
    Element.prototype.getAnimations = () => [];
  }
});

const baseTarget: GraphMenuTarget = { x: 10, y: 20, full: 3 };

function makeCallbacks() {
  return {
    onOpen: vi.fn(),
    onOpenInNewTab: vi.fn(),
    onCenter: vi.fn(),
    onOpenLocalGraph: vi.fn(),
    onFilter: vi.fn(),
    onExpand: vi.fn(),
  };
}

function menuItem(label: string): HTMLElement | undefined {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
  ).find((el) => el.textContent?.trim() === label);
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("mountGraphContextMenu", () => {
  it("renders note actions and fires callbacks on click", async () => {
    const callbacks = makeCallbacks();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const menu = mountGraphContextMenu(host, callbacks);

    menu.update(baseTarget);
    await flush();

    const center = menuItem("Center in Graph");
    expect(center).toBeTruthy();
    center!.click();
    await flush();

    expect(callbacks.onCenter).toHaveBeenCalledWith(3);
    menu.destroy();
  });

  it("closes on Escape, stays closed for the same target, and reopens for a fresh target", async () => {
    const callbacks = makeCallbacks();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const menu = mountGraphContextMenu(host, callbacks);

    menu.update(baseTarget);
    await flush();
    const openItem = menuItem("Open");
    expect(openItem).toBeTruthy();

    openItem!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await flush();
    expect(menuItem("Open")).toBeUndefined();

    menu.update(baseTarget);
    await flush();
    expect(menuItem("Open")).toBeUndefined();

    menu.update({ ...baseTarget });
    await flush();
    expect(menuItem("Open")).toBeTruthy();
    menu.destroy();
  });

  it("shows tag actions for tag targets and folder actions for folder targets", async () => {
    const callbacks = makeCallbacks();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const menu = mountGraphContextMenu(host, callbacks);

    menu.update({ ...baseTarget, isTag: true });
    await flush();
    expect(menuItem("Filter by tag")).toBeTruthy();
    expect(menuItem("Center in Graph")).toBeTruthy();
    expect(menuItem("Open")).toBeUndefined();

    menu.update({ ...baseTarget, isFolder: true });
    await flush();
    expect(menuItem("Reveal in Files")).toBeTruthy();
    expect(menuItem("Open in New Tab")).toBeUndefined();

    menu.destroy();
  });

  it("renders nothing without a target and cleans up on destroy", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const menu = mountGraphContextMenu(host, makeCallbacks());
    menu.update(null);
    await flush();
    expect(document.querySelector('[role="menu"]')).toBeNull();

    menu.update(baseTarget);
    await flush();
    expect(document.querySelector('[role="menu"]')).toBeTruthy();

    menu.destroy();
    await flush();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(host.children).toHaveLength(0);
  });
});
