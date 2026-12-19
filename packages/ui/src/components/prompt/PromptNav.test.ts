import { describe, expect, it, vi } from "vitest";
import { PromptNav, type PromptKeyEvent } from "./PromptNav";

function key(
  name: string,
  init: Partial<PromptKeyEvent> = {},
): PromptKeyEvent & { prevented: boolean } {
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

function makeNav(overrides: Partial<ConstructorParameters<typeof PromptNav>[0]> = {}) {
  const onChange = vi.fn();
  const onSelect = vi.fn();
  const onEscape = vi.fn();
  const onTab = vi.fn();
  const nav = new PromptNav({
    onSelect,
    onEscape,
    onTab,
    onChange,
    ...overrides,
  });
  nav.setTotal(3);
  return { nav, onChange, onSelect, onEscape, onTab };
}

describe("PromptNav", () => {
  it("wraps arrows and clamps when wrap is false", () => {
    const { nav } = makeNav();
    nav.onKeyDown(key("ArrowUp"));
    expect(nav.selectedIndex).toBe(2);
    nav.onKeyDown(key("ArrowDown"));
    expect(nav.selectedIndex).toBe(0);

    const clamped = makeNav({ wrap: false });
    clamped.nav.onKeyDown(key("ArrowUp"));
    expect(clamped.nav.selectedIndex).toBe(0);
    clamped.nav.onKeyDown(key("ArrowDown"));
    clamped.nav.onKeyDown(key("ArrowDown"));
    clamped.nav.onKeyDown(key("ArrowDown"));
    expect(clamped.nav.selectedIndex).toBe(2);
  });

  it("supports Home, End, paging and Ctrl+P/N with the exact modifier set", () => {
    const { nav } = makeNav({ pageSize: 2 });
    nav.setTotal(12);
    nav.onKeyDown(key("End"));
    expect(nav.selectedIndex).toBe(11);
    nav.onKeyDown(key("Home"));
    expect(nav.selectedIndex).toBe(0);
    nav.onKeyDown(key("PageDown"));
    expect(nav.selectedIndex).toBe(2);
    nav.onKeyDown(key("PageUp"));
    expect(nav.selectedIndex).toBe(0);
    nav.onKeyDown(key("n", { ctrlKey: true }));
    expect(nav.selectedIndex).toBe(1);
    nav.onKeyDown(key("p", { ctrlKey: true }));
    expect(nav.selectedIndex).toBe(0);
    // Meta/Alt variants are not the Ctrl+P/N binding.
    nav.onKeyDown(key("n", { metaKey: true }));
    expect(nav.selectedIndex).toBe(0);
  });

  it("selects on Enter, consumes Tab/Escape, and guards IME composition", () => {
    const { nav, onSelect, onEscape, onTab } = makeNav();
    nav.onKeyDown(key("ArrowDown"));
    const enter = key("Enter");
    nav.onKeyDown(enter);
    expect(onSelect).toHaveBeenCalledWith(1, enter);
    expect(enter.prevented).toBe(true);

    const composing = key("Enter", { isComposing: true });
    nav.onKeyDown(composing);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(composing.prevented).toBe(false);

    const tab = key("Tab");
    nav.onKeyDown(tab);
    expect(onTab).toHaveBeenCalledWith(tab);
    expect(tab.prevented).toBe(true);

    const composingTab = key("Tab", { isComposing: true });
    nav.onKeyDown(composingTab);
    expect(onTab).toHaveBeenCalledTimes(1);
    expect(composingTab.prevented).toBe(false);

    const escape = key("Escape");
    nav.onKeyDown(escape);
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(escape.prevented).toBe(true);

    const composingEscape = key("Escape", { isComposing: true });
    nav.onKeyDown(composingEscape);
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it("hover updates selection without a scroll request; keyboard moves request it", () => {
    const { nav } = makeNav();
    nav.hover(2);
    expect(nav.selectedIndex).toBe(2);
    expect(nav.scrollRequest).toBeNull();

    nav.onKeyDown(key("ArrowDown"));
    expect(nav.selectedIndex).toBe(0);
    expect(nav.scrollRequest).toEqual({ index: 0, token: 1 });

    nav.reset();
    expect(nav.selectedIndex).toBe(0);
    expect(nav.scrollRequest).toBeNull();
  });

  it("clamps a shrinking list and ignores keys on an empty list", () => {
    const { nav, onSelect } = makeNav();
    nav.onKeyDown(key("ArrowUp"));
    expect(nav.selectedIndex).toBe(2);
    nav.setTotal(1);
    expect(nav.selectedIndex).toBe(0);

    nav.setTotal(0);
    const enter = key("Enter");
    nav.onKeyDown(enter);
    expect(onSelect).not.toHaveBeenCalled();
    expect(enter.prevented).toBe(true);
  });
});
