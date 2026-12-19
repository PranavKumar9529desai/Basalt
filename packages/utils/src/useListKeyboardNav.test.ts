// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  useListKeyboardNav,
  type ListNavigationKeyEvent,
} from "./useListKeyboardNav";

function key(
  name: string,
  init: Partial<ListNavigationKeyEvent> = {},
): ListNavigationKeyEvent & { prevented: boolean } {
  const event = {
    key: name,
    prevented: false,
    preventDefault() {
      event.prevented = true;
    },
    ...init,
  };
  return event;
}

const items = ["a", "b", "c"];

describe("useListKeyboardNav", () => {
  it("wraps down past the last item and up from the first", () => {
    const { result } = renderHook(() =>
      useListKeyboardNav({ items, onSelect: vi.fn() }),
    );

    expect(result.current.selectedIndex).toBe(0);

    act(() => result.current.onKeyDown(key("ArrowUp")));
    expect(result.current.selectedIndex).toBe(2); // wrapped to the end

    act(() => result.current.onKeyDown(key("ArrowDown")));
    expect(result.current.selectedIndex).toBe(0); // wrapped back
  });

  it("selects the highlighted item on Enter and swallows the key", () => {
    const onSelect = vi.fn();
    const { result } = renderHook(() =>
      useListKeyboardNav({ items, onSelect }),
    );

    act(() => result.current.onKeyDown(key("ArrowDown")));
    const enter = key("Enter");
    act(() => result.current.onKeyDown(enter));

    expect(onSelect).toHaveBeenCalledWith("b", 1, enter);
    expect(enter.prevented).toBe(true);
  });

  it("does not select on an empty list, and still swallows handled keys", () => {
    const onSelect = vi.fn();
    const { result } = renderHook(() =>
      useListKeyboardNav({ items: [], onSelect }),
    );

    const enter = key("Enter");
    act(() => result.current.onKeyDown(enter));
    const down = key("ArrowDown");
    act(() => result.current.onKeyDown(down));
    const end = key("End");
    act(() => result.current.onKeyDown(end));

    expect(onSelect).not.toHaveBeenCalled();
    expect(enter.prevented).toBe(true);
    expect(down.prevented).toBe(true);
    expect(end.prevented).toBe(true);
  });

  it("ignores keys it does not own", () => {
    const onSelect = vi.fn();
    const { result } = renderHook(() =>
      useListKeyboardNav({ items, onSelect }),
    );

    const letter = key("a");
    act(() => result.current.onKeyDown(letter));

    expect(letter.prevented).toBe(false);
    expect(result.current.selectedIndex).toBe(0);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("consumes Tab and delegates surface-controlled behavior", () => {
    const onTab = vi.fn();
    const { result } = renderHook(() =>
      useListKeyboardNav({ items, onSelect: vi.fn(), onTab }),
    );

    const tab = key("Tab");
    act(() => result.current.onKeyDown(tab));

    expect(tab.prevented).toBe(true);
    expect(onTab).toHaveBeenCalledWith(tab);
    expect(result.current.selectedIndex).toBe(0);
  });

  it("handles Home and End without wrapping", () => {
    const { result } = renderHook(() =>
      useListKeyboardNav({ items, onSelect: vi.fn() }),
    );

    const end = key("End");
    act(() => result.current.onKeyDown(end));
    expect(result.current.selectedIndex).toBe(2);
    expect(end.prevented).toBe(true);

    const home = key("Home");
    act(() => result.current.onKeyDown(home));
    expect(result.current.selectedIndex).toBe(0);
    expect(home.prevented).toBe(true);
  });

  it("moves by a visible page with PageDown/PageUp and clamps at ends", () => {
    const many = Array.from({ length: 12 }, (_, index) => `item-${index}`);
    const { result } = renderHook(() =>
      useListKeyboardNav({ items: many, onSelect: vi.fn(), pageSize: 4 }),
    );

    act(() => result.current.onKeyDown(key("PageDown")));
    expect(result.current.selectedIndex).toBe(4);
    act(() => result.current.onKeyDown(key("PageDown")));
    expect(result.current.selectedIndex).toBe(8);
    act(() => result.current.onKeyDown(key("PageDown")));
    expect(result.current.selectedIndex).toBe(11);
    act(() => result.current.onKeyDown(key("PageUp")));
    expect(result.current.selectedIndex).toBe(7);
  });

  it("moves like arrows with Ctrl+N and Ctrl+P", () => {
    const { result } = renderHook(() =>
      useListKeyboardNav({ items, onSelect: vi.fn() }),
    );

    const ctrlN = key("n", { ctrlKey: true });
    act(() => result.current.onKeyDown(ctrlN));
    expect(result.current.selectedIndex).toBe(1);
    expect(ctrlN.prevented).toBe(true);

    const ctrlP = key("p", { ctrlKey: true });
    act(() => result.current.onKeyDown(ctrlP));
    expect(result.current.selectedIndex).toBe(0);
    expect(ctrlP.prevented).toBe(true);

    act(() => result.current.onKeyDown(key("p", { ctrlKey: true })));
    expect(result.current.selectedIndex).toBe(2);
  });

  it("clamps arrows when wrap is false", () => {
    const { result } = renderHook(() =>
      useListKeyboardNav({ items, onSelect: vi.fn(), wrap: false }),
    );

    act(() => result.current.onKeyDown(key("ArrowUp")));
    expect(result.current.selectedIndex).toBe(0);
    act(() => result.current.onKeyDown(key("End")));
    act(() => result.current.onKeyDown(key("ArrowDown")));
    expect(result.current.selectedIndex).toBe(2);
  });

  it("routes Escape to the dismissal handler", () => {
    const onEscape = vi.fn();
    const { result } = renderHook(() =>
      useListKeyboardNav({ items, onSelect: vi.fn(), onEscape }),
    );

    const escape = key("Escape");
    act(() => result.current.onKeyDown(escape));

    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(escape.prevented).toBe(true);
  });

  it("guards Enter, arrows, paging, Escape, and Tab during IME composition", () => {
    const onSelect = vi.fn();
    const onTab = vi.fn();
    const onEscape = vi.fn();
    const { result } = renderHook(() =>
      useListKeyboardNav({ items, onSelect, onTab, onEscape }),
    );

    for (const name of ["Enter", "ArrowDown", "PageDown", "Escape", "Tab"]) {
      const event = key(name, { isComposing: true });
      act(() => result.current.onKeyDown(event));
      expect(event.prevented).toBe(false);
    }
    const keyCode229 = key("Enter", { keyCode: 229 });
    act(() => result.current.onKeyDown(keyCode229));
    expect(keyCode229.prevented).toBe(false);

    expect(onSelect).not.toHaveBeenCalled();
    expect(onTab).not.toHaveBeenCalled();
    expect(onEscape).not.toHaveBeenCalled();
    expect(result.current.selectedIndex).toBe(0);

    // Home/End and Ctrl+P/N retain Obsidian's unguarded behavior.
    const home = key("Home", { isComposing: true });
    act(() => result.current.onKeyDown(home));
    expect(home.prevented).toBe(true);
    const ctrlN = key("n", { ctrlKey: true, isComposing: true });
    act(() => result.current.onKeyDown(ctrlN));
    expect(ctrlN.prevented).toBe(true);
    expect(result.current.selectedIndex).toBe(1);
  });

  it("hover moves selection without scrolling; keyboard requests nearest scroll", () => {
    const { result } = renderHook(() =>
      useListKeyboardNav({ items, onSelect: vi.fn() }),
    );

    act(() => result.current.hover(2));
    expect(result.current.selectedIndex).toBe(2);
    expect(result.current.scrollRequest).toBeNull();

    act(() => result.current.onKeyDown(key("ArrowUp")));
    expect(result.current.selectedIndex).toBe(1);
    const firstRequest = result.current.scrollRequest;
    expect(firstRequest?.index).toBe(1);

    // Repeating a keyboard move to the same row still bumps the token so a
    // scrolled-away selection can be brought back.
    act(() => result.current.onKeyDown(key("Home")));
    expect(result.current.scrollRequest?.index).toBe(0);
    act(() => result.current.onKeyDown(key("Home")));
    expect(result.current.scrollRequest?.token).not.toBe(
      firstRequest?.token,
    );
  });

  it("resets the highlight and clears a pending scroll request", () => {
    const { result } = renderHook(() =>
      useListKeyboardNav({ items, onSelect: vi.fn() }),
    );

    act(() => result.current.onKeyDown(key("ArrowDown")));
    expect(result.current.selectedIndex).toBe(1);
    expect(result.current.scrollRequest?.index).toBe(1);

    act(() => result.current.reset());
    expect(result.current.selectedIndex).toBe(0);
    expect(result.current.scrollRequest).toBeNull();
  });

  it("clamps selection when the list shrinks", () => {
    const onSelect = vi.fn();
    const { result, rerender } = renderHook(
      ({ list }: { list: string[] }) =>
        useListKeyboardNav({ items: list, onSelect }),
      { initialProps: { list: items } },
    );

    act(() => result.current.onKeyDown(key("End")));
    expect(result.current.selectedIndex).toBe(2);

    rerender({ list: ["a", "b"] });
    expect(result.current.selectedIndex).toBe(1);
    act(() => result.current.onKeyDown(key("Enter")));
    expect(onSelect).toHaveBeenCalledWith("b", 1, expect.anything());
  });

  it("supports a controlled selected index and reports changes with source", () => {
    const onSelectedIndexChange = vi.fn();
    const { result, rerender } = renderHook(
      ({ index }: { index: number }) =>
        useListKeyboardNav({
          items,
          onSelect: vi.fn(),
          selectedIndex: index,
          onSelectedIndexChange,
        }),
      { initialProps: { index: 0 } },
    );

    act(() => result.current.hover(2));
    expect(onSelectedIndexChange).toHaveBeenLastCalledWith(2, "pointer");

    act(() => result.current.onKeyDown(key("ArrowDown")));
    expect(onSelectedIndexChange).toHaveBeenLastCalledWith(1, "keyboard");

    rerender({ index: 1 });
    expect(result.current.selectedIndex).toBe(1);
  });
});
