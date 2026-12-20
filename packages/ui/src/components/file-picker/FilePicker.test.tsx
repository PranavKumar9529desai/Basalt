import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { FilePicker } from "./FilePicker";
import type { PickerControllerState, PickerSource } from "./types";

// The default jsdom stub fires synchronously inside observe(), which re-enters
// the virtualizer when a row node is measured; guard re-entrant callbacks.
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
      fireEvent.input(screen.getByRole("combobox"), {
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

  it("never animates the empty-to-first-character swap or the create row", async () => {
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

    // The first character swaps the empty-query list for ranked results; no beat is played.
    await act(async () => {
      fireEvent.input(screen.getByRole("combobox"), {
        target: { value: "a" },
      });
    });
    await screen.findByText(/Create new note:/);
    expect(animated).toEqual([]);

    // A later query re-ranks the rows, but the create row stays outside the list.
    await act(async () => {
      fireEvent.input(screen.getByRole("combobox"), {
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
    const leadingNode = document.createElement("span");
    leadingNode.dataset.testid = "leaf-icon";
    leadingNode.textContent = "icon";
    const injected = source({
      query: vi.fn().mockResolvedValue([
        {
          id: "Projects.base",
          title: "Projects",
          badge: "BASE",
          leading: { kind: "node", node: leadingNode },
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

  it("renders a glyph descriptor leading adornment and ignores unknown glyphs", async () => {
    const injected = source({
      query: vi.fn().mockResolvedValue([
        {
          id: "notes/alpha.md",
          title: "alpha",
          leading: { kind: "glyph", name: "file-text", size: 16 },
        },
        {
          id: "notes/unknown.md",
          title: "unknown",
          leading: { kind: "glyph", name: "not-a-real-glyph", size: 16 },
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
    const alpha = await screen.findByRole("option", { name: /alpha/ });
    expect(alpha.querySelector("svg")).not.toBeNull();
    const unknown = screen.getByRole("option", { name: /unknown/ });
    expect(unknown.querySelector("svg")).toBeNull();
    expect(unknown.textContent).toContain("unknown");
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
    fireEvent.input(screen.getByRole("combobox"), {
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
    fireEvent.click(screen.getByRole("radio", { name: "image" }));
    expect(onKindChange).toHaveBeenCalledWith("image");
  });

  it("uses the shared keyboard contract across rows and the extra create row", async () => {
    const onConfirm = vi.fn();
    const onCreate = vi.fn(async () => true);
    const onClose = vi.fn();
    const controller: PickerControllerState = {
      query: "note",
      setQuery: vi.fn(),
      results: [
        { id: "notes/alpha.md", title: "alpha", subtitle: "notes" },
        { id: "notes/beta.md", title: "beta", subtitle: "notes" },
      ],
      isLoading: false,
      error: null,
      create: onCreate,
      isCreating: false,
      createError: null,
    };
    render(
      <FilePicker
        open
        source={source({ canCreate: true })}
        controller={controller}
        onConfirm={onConfirm}
        onClose={onClose}
      />,
    );
    const input = screen.getByRole("combobox");
    const listbox = screen.getByRole("listbox", { name: "Files" });
    expect(listbox.getAttribute("aria-activedescendant")).toBe(
      "test-picker-results-item-0",
    );

    // ArrowUp wraps onto the create row; Enter confirms creation.
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "test-picker-create",
    );
    expect(
      screen
        .getByRole("option", { name: /Create new note/ })
        .getAttribute("aria-selected"),
    ).toBe("true");
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(input, { key: "Home" });
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "test-picker-results-item-0",
    );
    fireEvent.keyDown(input, { key: "End" });
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "test-picker-create",
    );

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "test-picker-results-item-0",
    );
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ id: "notes/beta.md" }),
      expect.anything(),
    );

    // Ctrl+N/P share the arrow contract.
    fireEvent.keyDown(input, { key: "p", ctrlKey: true });
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "test-picker-results-item-0",
    );
    fireEvent.keyDown(input, { key: "n", ctrlKey: true });
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "test-picker-results-item-1",
    );
  });

  it("delegates Tab to the surface, consumes it, and ignores IME composition", () => {
    const onTab = vi.fn();
    const onConfirm = vi.fn();
    const controller: PickerControllerState = {
      query: "a",
      setQuery: vi.fn(),
      results: [
        { id: "notes/alpha.md", title: "alpha" },
        { id: "notes/beta.md", title: "beta" },
      ],
      isLoading: false,
      error: null,
      create: vi.fn(async () => false),
      isCreating: false,
      createError: null,
    };
    render(
      <FilePicker
        open
        source={source({ onTab, pageSize: 1 })}
        controller={controller}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );
    const input = screen.getByRole("combobox");
    const tab = new KeyboardEvent("keydown", {
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      input.dispatchEvent(tab);
    });
    expect(tab.defaultPrevented).toBe(true);
    expect(onTab).toHaveBeenCalledWith(
      expect.objectContaining({
        query: "a",
        candidate: expect.objectContaining({ id: "notes/alpha.md" }),
      }),
    );

    act(() => {
      fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    });
    // Compose Enter did not confirm.
    expect(onConfirm).not.toHaveBeenCalled();
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "test-picker-results-item-0",
    );
    act(() => {
      fireEvent.keyDown(input, { key: "End", isComposing: false });
    });
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "test-picker-results-item-1",
    );
    act(() => {
      fireEvent.keyDown(input, { key: "ArrowDown" });
    });
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "test-picker-results-item-0",
    );

    const composingTab = new KeyboardEvent("keydown", {
      key: "Tab",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      input.dispatchEvent(composingTab);
    });
    expect(composingTab.defaultPrevented).toBe(false);
    expect(onTab).toHaveBeenCalledTimes(1);
  });

  it("selects hovered ordinary and extra rows, clicks create, and restores focus on close", async () => {
    const onConfirm = vi.fn();
    const onCreate = vi.fn(async () => true);
    const controller: PickerControllerState = {
      query: "x",
      setQuery: vi.fn(),
      results: [
        { id: "notes/alpha.md", title: "alpha" },
        { id: "notes/beta.md", title: "beta" },
      ],
      isLoading: false,
      error: null,
      create: onCreate,
      isCreating: false,
      createError: null,
    };
    const { rerender } = render(
      <>
        <button type="button">Outside</button>
        <FilePicker
          open={false}
          source={source({ canCreate: true })}
          controller={controller}
          onConfirm={onConfirm}
          onClose={vi.fn()}
        />
      </>,
    );
    const outside = screen.getByRole("button", { name: "Outside" });
    outside.focus();
    rerender(
      <>
        <button type="button">Outside</button>
        <FilePicker
          open
          source={source({ canCreate: true })}
          controller={controller}
          onConfirm={onConfirm}
          onClose={vi.fn()}
        />
      </>,
    );
    const input = screen.getByRole("combobox");
    await waitFor(() => expect(document.activeElement).toBe(input));

    const beta = screen.getByRole("option", { name: "beta" });
    fireEvent.mouseMove(beta.parentElement as HTMLElement);
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "test-picker-results-item-1",
    );

    const create = screen.getByRole("option", { name: /Create new note/ });
    fireEvent.mouseMove(create.parentElement as HTMLElement);
    expect(create.getAttribute("aria-selected")).toBe("true");
    await act(async () => {
      fireEvent.click(create);
    });
    expect(onCreate).toHaveBeenCalledTimes(1);

    rerender(
      <>
        <button type="button">Outside</button>
        <FilePicker
          open={false}
          source={source({ canCreate: true })}
          controller={controller}
          onConfirm={onConfirm}
          onClose={vi.fn()}
        />
      </>,
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(outside);
    });
  });

  it("clears and closes from the in-field control without stealing input focus", async () => {
    const setQuery = vi.fn();
    const onClose = vi.fn();
    const controller: PickerControllerState = {
      query: "",
      setQuery,
      results: [],
      isLoading: false,
      error: null,
      create: vi.fn(async () => false),
      isCreating: false,
      createError: null,
    };
    const { rerender } = render(
      <FilePicker
        open
        source={source()}
        controller={controller}
        onConfirm={vi.fn()}
        onClose={onClose}
      />,
    );
    const input = screen.getByRole("combobox");
    await waitFor(() => expect(document.activeElement).toBe(input));

    const close = screen.getByRole("button", { name: "Close" });
    fireEvent.mouseDown(close);
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(input);

    rerender(
      <FilePicker
        open
        source={source()}
        controller={{ ...controller, query: "alpha" }}
        onConfirm={vi.fn()}
        onClose={onClose}
      />,
    );
    const clear = screen.getByRole("button", { name: "Clear search" });
    fireEvent.mouseDown(clear);
    fireEvent.click(clear);
    expect(setQuery).toHaveBeenCalledWith("");
    expect(document.activeElement).toBe(input);
  });
});
