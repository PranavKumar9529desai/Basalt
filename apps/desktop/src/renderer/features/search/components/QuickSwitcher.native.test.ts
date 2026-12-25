// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createSearchController } from "../lib/searchController";
import { mountQuickSwitcher } from "./QuickSwitcher.native";

describe("native QuickSwitcher", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("creates the controller lazily while open, closes cleanly, and restores focus", async () => {
    const search = createSearchController();
    const trigger = document.createElement("button");
    trigger.textContent = "focus target";
    document.body.appendChild(trigger);
    trigger.focus();

    const handle = mountQuickSwitcher({
      search,
      onOpen: vi.fn(),
    });
    expect(document.querySelector("[data-palette]")).toBeNull();

    search.setState({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [
        { path: "notes/alpha.md", title: "alpha", score: 10, indices: [] },
      ],
      isSwitcherLoading: false,
      switcherError: null,
    });
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-controls="quick-switcher-results"]',
    );
    expect(input).not.toBeNull();
    expect(document.getElementById("quick-switcher-results")).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(input);

    search.getState().closeSwitcher();
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelector("[data-palette]")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    handle.destroy();
  });
});
