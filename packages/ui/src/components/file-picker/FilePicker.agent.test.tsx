import {
  cleanup,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createAgent } from "../ui/agent";
import { FilePicker } from "./FilePicker";
import type { PickerSource } from "./types";

// One bridge per file, created before the first render (spec §5.5).
const agent = createAgent({ allow: () => true });

class GuardedResizeObserver {
  private firing = false;
  constructor(private cb: ResizeObserverCallback) {}
  observe(el: Element) {
    if (this.firing) return;
    this.firing = true;
    try {
      this.cb(
        [
          {
            target: el,
            contentRect: el.getBoundingClientRect(),
            borderBoxSize: [],
            contentBoxSize: [],
            devicePixelContentBoxSize: [],
          } as unknown as ResizeObserverEntry,
        ],
        this as unknown as ResizeObserver,
      );
    } finally {
      this.firing = false;
    }
  }
  unobserve() {}
  disconnect() {}
}

// @tanstack/react-virtual measures the scroll element via offsetHeight /
// offsetWidth, which are 0 in jsdom. Force a viewport so rows render.
beforeAll(() => {
  globalThis.ResizeObserver =
    GuardedResizeObserver as unknown as typeof ResizeObserver;
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 600,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 300,
  });
});

function source(): PickerSource {
  const alpha = { id: "notes/alpha.md", title: "alpha", subtitle: "notes" };
  const beta = { id: "notes/beta.md", title: "beta", subtitle: "notes" };
  return {
    query: vi.fn(async (text: string) => (text ? [alpha] : [alpha, beta])),
    placeholder: "Open file…",
    emptyLabel: "No files found",
    idPrefix: "agent-picker",
  };
}

describe("FilePicker agent surface", () => {
  afterEach(() => {
    cleanup();
  });

  it("publishes the combobox by its placeholder-derived label and drives it", async () => {
    render(
      <FilePicker
        open
        source={source()}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    await screen.findByRole("option", { name: /alpha/ });

    const input = agent
      .snapshot()
      .filter((component) => !component.offPage)
      .find((component) => component.component === "input");
    expect(input?.label).toBe("Open file");

    const result = await agent.act({
      steps: [{ ref: "Open file", action: "setValue", args: ["alp"] }],
    });
    expect(result.ok).toBe(true);
    expect((screen.getByRole("combobox") as HTMLInputElement).value).toBe(
      "alp",
    );
  });
});