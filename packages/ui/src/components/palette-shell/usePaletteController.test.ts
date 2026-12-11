// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  usePaletteController,
  type PaletteControllerOptions,
} from "./usePaletteController";

function key(name: string) {
  const event = {
    key: name,
    preventDefault: vi.fn(),
  };
  return event as unknown as ReactKeyboardEvent<HTMLInputElement> & {
    preventDefault: ReturnType<typeof vi.fn>;
  };
}

function setup(overrides: Partial<PaletteControllerOptions<string>> = {}) {
  const source = ["alpha.md", "beta.md", "gamma.md"];
  const options: PaletteControllerOptions<string> = {
    open: true,
    getItems: (query) =>
      source.filter((name) => name.includes(query.toLowerCase())),
    onSelect: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  const rendered = renderHook(
    (props: PaletteControllerOptions<string>) => usePaletteController(props),
    { initialProps: options },
  );
  return { options, ...rendered };
}

describe("usePaletteController", () => {
  it("wraps selection past both ends by default", () => {
    const { result } = setup();

    act(() => result.current.onKeyDown(key("ArrowUp")));
    expect(result.current.selectedIndex).toBe(2);

    act(() => result.current.onKeyDown(key("ArrowDown")));
    expect(result.current.selectedIndex).toBe(0);

    act(() => result.current.selectPrev());
    expect(result.current.selectedIndex).toBe(2);

    act(() => result.current.selectNext());
    expect(result.current.selectedIndex).toBe(0);
  });

  it("clamps selection when wrap is false", () => {
    const { result } = setup({ wrap: false });

    act(() => result.current.onKeyDown(key("ArrowUp")));
    expect(result.current.selectedIndex).toBe(0);

    act(() => result.current.selectNext());
    act(() => result.current.selectNext());
    act(() => result.current.selectNext());
    expect(result.current.selectedIndex).toBe(2);

    act(() => result.current.onKeyDown(key("ArrowDown")));
    expect(result.current.selectedIndex).toBe(2);
  });

  it("resets selection when the query changes and derives filtered items", async () => {
    const { result } = setup();

    act(() => result.current.selectNext());
    expect(result.current.selectedIndex).toBe(1);

    act(() => result.current.setQuery("beta"));
    await act(async () => {});

    expect(result.current.query).toBe("beta");
    expect(result.current.selectedIndex).toBe(0);
    expect(result.current.items).toEqual(["beta.md"]);
  });

  it("selects the highlighted item on Enter and swallows the key", () => {
    const onSelect = vi.fn();
    const { result } = setup({ onSelect });

    act(() => result.current.selectNext());
    const enter = key("Enter");
    act(() => result.current.onKeyDown(enter));

    expect(onSelect).toHaveBeenCalledWith("beta.md");
    expect(enter.preventDefault).toHaveBeenCalled();
  });

  it("routes Escape to onClose by default and to onEscape when overridden", () => {
    const onClose = vi.fn();
    const onEscape = vi.fn();
    const first = setup({ onClose, onEscape });
    act(() => first.result.current.onKeyDown(key("Escape")));
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    first.unmount();

    const onClose2 = vi.fn();
    const second = setup({ onClose: onClose2 });
    act(() => second.result.current.selectNext());
    act(() => second.result.current.onKeyDown(key("Escape")));
    expect(onClose2).toHaveBeenCalledTimes(1);
    expect(second.result.current.selectedIndex).toBe(1);
  });

  it("returns no items while closed and resets query and selection on open", async () => {
    const { result, rerender, options } = setup();

    act(() => result.current.setQuery("beta"));
    await act(async () => {});
    act(() => result.current.selectNext());

    rerender({ ...options, open: false });
    expect(result.current.items).toEqual([]);

    rerender({ ...options, open: true });
    await act(async () => {});
    expect(result.current.query).toBe("");
    expect(result.current.selectedIndex).toBe(0);
    expect(result.current.items).toEqual(["alpha.md", "beta.md", "gamma.md"]);
  });

  it("clamps the selection when the item list shrinks", async () => {
    const onSelect = vi.fn();
    const source = ["alpha.md", "beta.md", "gamma.md"];
    const options: PaletteControllerOptions<string> = {
      open: true,
      getItems: () => source,
      onSelect,
      onClose: vi.fn(),
    };
    const { result, rerender } = renderHook(
      (props: PaletteControllerOptions<string>) => usePaletteController(props),
      { initialProps: options },
    );

    act(() => result.current.selectNext());
    act(() => result.current.selectNext());
    expect(result.current.selectedIndex).toBe(2);

    source.splice(1);
    rerender({ ...options, getItems: () => source });
    await act(async () => {});

    expect(result.current.selectedIndex).toBe(0);

    // Rebuild a 3-item source, move to the end, then shrink to 2 items:
    // the effective index clamps to the new last item and Enter selects it.
    source.push("beta.md", "gamma.md");
    rerender({ ...options, getItems: () => source });
    act(() => result.current.selectNext());
    act(() => result.current.selectNext());
    expect(result.current.selectedIndex).toBe(2);

    source.splice(1);
    rerender({ ...options, getItems: () => source });
    await act(async () => {});
    expect(result.current.selectedIndex).toBe(0);
  });

  it("activates an extra trailing row on Enter instead of an item", () => {
    const onSelect = vi.fn();
    const onSelectExtra = vi.fn();
    const { result } = setup({ onSelect, onSelectExtra, extraCount: 1 });

    act(() => result.current.selectNext());
    act(() => result.current.selectNext());
    act(() => result.current.selectNext());
    expect(result.current.selectedIndex).toBe(3);

    act(() => result.current.onKeyDown(key("Enter")));
    expect(onSelectExtra).toHaveBeenCalledWith(0);
    expect(onSelect).not.toHaveBeenCalled();

    act(() => result.current.selectNext());
    expect(result.current.selectedIndex).toBe(0);
  });

  it("does not select on Enter with an empty list but swallows the key", () => {
    const onSelect = vi.fn();
    const { result } = setup({ onSelect, getItems: () => [] });

    const enter = key("Enter");
    act(() => result.current.onKeyDown(enter));

    expect(onSelect).not.toHaveBeenCalled();
    expect(enter.preventDefault).toHaveBeenCalled();
    expect(result.current.selectedIndex).toBe(0);
  });

  it("selects an item directly via onSelectItem", () => {
    const onSelect = vi.fn();
    const { result } = setup({ onSelect });

    act(() => result.current.onSelectItem("gamma.md"));

    expect(onSelect).toHaveBeenCalledWith("gamma.md");
  });

  it("ignores keys it does not own", () => {
    const { result } = setup();
    const tab = key("Tab");

    act(() => result.current.onKeyDown(tab));

    expect(tab.preventDefault).not.toHaveBeenCalled();
    expect(result.current.selectedIndex).toBe(0);
  });
});
