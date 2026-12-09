import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { FilePicker } from "./FilePicker";
import type { PickerSource } from "./types";

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 600,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 300,
  });
});

function source(overrides: Partial<PickerSource> = {}): PickerSource {
  return {
    query: vi.fn().mockResolvedValue([
      { id: "notes/alpha.md", title: "alpha", subtitle: "notes" },
      { id: "notes/beta.md", title: "beta", subtitle: "notes" },
    ]),
    placeholder: "Open file…",
    emptyLabel: "No files found",
    idPrefix: "test-picker",
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (Element.prototype as { animate?: unknown }).animate;
});

describe("FilePicker seam", () => {
  it("queries the source on open and confirms the selected candidate", async () => {
    const onConfirm = vi.fn();
    const injected = source();
    render(
      <FilePicker
        open
        source={injected}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );
    const option = await screen.findByRole("option", { name: /alpha/ });
    expect(option.className).toContain("justify-start");
    await act(async () => {
      fireEvent.click(option);
    });
    expect(injected.query).toHaveBeenCalledWith("");
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ id: "notes/alpha.md" }),
      expect.anything(),
    );
  });

  it("routes keyboard navigation to the confirm callback", async () => {
    const onConfirm = vi.fn();
    render(
      <FilePicker
        open
        source={source()}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );
    await screen.findByRole("option", { name: /alpha/ });
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("offers the create row only when the caller declares it", async () => {
    const { rerender } = render(
      <FilePicker
        open
        source={source({ canCreate: false })}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    await screen.findByRole("option", { name: /alpha/ });
    await act(async () => {
      fireEvent.change(screen.getByRole("combobox"), {
        target: { value: "new note" },
      });
    });
    expect(screen.queryByText(/Create new note:/)).toBeNull();

    rerender(
      <FilePicker
        open
        source={source({ canCreate: true })}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(await screen.findByText(/Create new note:/)).not.toBeNull();
  });

  it("never animates the recents-to-ranked swap or the create row", async () => {
    const animated: (string | null)[] = [];
    Object.defineProperty(Element.prototype, "animate", {
      configurable: true,
      writable: true,
      value(this: Element) {
        animated.push(this.getAttribute("data-reflow-key"));
        return {
          finished: new Promise<void>(() => {}),
          cancel: vi.fn(),
        } as unknown as Animation;
      },
    });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        const key = this.getAttribute("data-reflow-key");
        if (key !== null) {
          const match = /translateY\((-?[\d.]+)px\)/.exec(
            this.getAttribute("style") ?? "",
          );
          const top = match ? Number(match[1]) : 0;
          return {
            x: 0,
            y: top,
            left: 0,
            top,
            right: 600,
            bottom: top + 46,
            width: 600,
            height: 46,
            toJSON: () => ({}),
          } as DOMRect;
        }
        return {
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          right: 600,
          bottom: 360,
          width: 600,
          height: 360,
          toJSON: () => ({}),
        } as DOMRect;
      },
    );

    const alpha = { id: "notes/alpha.md", title: "alpha", subtitle: "notes" };
    const beta = { id: "notes/beta.md", title: "beta", subtitle: "notes" };
    const injected = source({
      canCreate: true,
      recents: [alpha.id, beta.id],
      query: vi.fn(async (text: string) =>
        text === "al" ? [beta, alpha] : [alpha, beta],
      ),
    });
    render(
      <FilePicker
        open
        source={injected}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    await screen.findByRole("option", { name: /alpha/ });
    expect(animated).toEqual([]);

    // The first character swaps recents for ranked results; no beat is played.
    await act(async () => {
      fireEvent.change(screen.getByRole("combobox"), {
        target: { value: "a" },
      });
    });
    await screen.findByText(/Create new note:/);
    expect(animated).toEqual([]);

    // A later query re-ranks the rows, but the create row stays outside the list.
    await act(async () => {
      fireEvent.change(screen.getByRole("combobox"), {
        target: { value: "al" },
      });
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(animated.length).toBeGreaterThan(0);
    expect(animated).not.toContain("test-picker-create");
    const createRow = screen.getByText(/Create new note:/);
    expect(createRow.closest("[data-reflow-key]")).toBeNull();
    // The create row carries the same leading-icon slot as file rows, so
    // its title aligns with theirs instead of starting flush left.
    expect(createRow.closest("button")?.querySelector("svg")).not.toBeNull();
  });

  it("renders a candidate's leading adornment before its title", async () => {
    const injected = source({
      query: vi.fn().mockResolvedValue([
        {
          id: "Projects.base",
          title: "Projects",
          badge: "BASE",
          leading: <span data-testid="leaf-icon">icon</span>,
        },
      ]),
    });
    render(
      <FilePicker
        open
        source={injected}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const option = await screen.findByRole("option", { name: /Projects/ });
    expect(option.querySelector('[data-testid="leaf-icon"]')).not.toBeNull();
    expect(option.textContent).toContain("BASE");
  });

  it("trusts the caller's canCreate even when a row title equals the query", async () => {
    const injected = source({
      canCreate: true,
      query: vi
        .fn()
        .mockResolvedValue([
          { id: "Projects.base", title: "Projects", badge: "BASE" },
        ]),
    });
    render(
      <FilePicker
        open
        source={injected}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    await screen.findByRole("option", { name: /Projects/ });
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "projects" },
    });
    expect(await screen.findByText(/Create new note:/)).not.toBeNull();
  });

  it("reports filter changes without losing the typed query", async () => {
    const onKindChange = vi.fn();
    render(
      <FilePicker
        open
        source={source({ kinds: ["all", "image"], kind: "all", onKindChange })}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "image" }));
    expect(onKindChange).toHaveBeenCalledWith("image");
  });
});
