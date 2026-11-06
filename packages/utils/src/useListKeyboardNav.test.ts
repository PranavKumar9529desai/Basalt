// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  useListKeyboardNav,
  type ListNavigationKeyEvent,
} from "./useListKeyboardNav";

function key(name: string): ListNavigationKeyEvent & { prevented: boolean } {
  const event = {
    key: name,
    prevented: false,
    preventDefault() {
      event.prevented = true;
    },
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

    expect(onSelect).toHaveBeenCalledWith("b", 1);
    expect(enter.prevented).toBe(true);
  });

  it("does not select on an empty list, and still swallows Enter/ArrowDown", () => {
    const onSelect = vi.fn();
    const { result } = renderHook(() =>
      useListKeyboardNav({ items: [], onSelect }),
    );

    const enter = key("Enter");
    act(() => result.current.onKeyDown(enter));
    const down = key("ArrowDown");
    act(() => result.current.onKeyDown(down));

    expect(onSelect).not.toHaveBeenCalled();
    expect(enter.prevented).toBe(true);
    expect(down.prevented).toBe(true);
  });

  it("ignores keys it does not own", () => {
    const onSelect = vi.fn();
    const { result } = renderHook(() =>
      useListKeyboardNav({ items, onSelect }),
    );

    const tab = key("Tab");
    act(() => result.current.onKeyDown(tab));

    expect(tab.prevented).toBe(false);
    expect(result.current.selectedIndex).toBe(0);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("resets the highlight", () => {
    const { result } = renderHook(() =>
      useListKeyboardNav({ items, onSelect: vi.fn() }),
    );

    act(() => result.current.onKeyDown(key("ArrowDown")));
    expect(result.current.selectedIndex).toBe(1);

    act(() => result.current.reset());
    expect(result.current.selectedIndex).toBe(0);
  });
});
