import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ThemeMeta } from "@workspace/theme/manifest";
import {
  REPEAT_STEP_INTERVAL_MS,
  useThemePickerNavigation,
} from "./useThemePickerNavigation";

const mockThemes: ThemeMeta[] = [
  { id: "catppuccin-latte", label: "Catppuccin Latte", mode: "light" },
  { id: "catppuccin-mocha", label: "Catppuccin Mocha", mode: "dark" },
  { id: "dark", label: "Dark", mode: "dark" },
  { id: "dracula", label: "Dracula", mode: "dark" },
  { id: "light", label: "Light", mode: "light" },
  { id: "solarized-dark", label: "Solarized Dark", mode: "dark" },
];

describe("useThemePickerNavigation", () => {
  afterEach(() => {
    cleanup();
  });

  it("navigates with ArrowRight and ArrowLeft", () => {
    const handleSelect = vi.fn();
    renderHook(() =>
      useThemePickerNavigation({
        themes: mockThemes,
        activeIndex: 2, // "dark"
        onSelectIndex: handleSelect,
      }),
    );

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    });
    expect(handleSelect).toHaveBeenCalledWith(3); // "dracula"

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" }));
    });
    expect(handleSelect).toHaveBeenCalledWith(1); // "catppuccin-mocha"
  });

  it("jumps to theme by first letter and cycles duplicates", () => {
    const handleSelect = vi.fn();

    const { rerender } = renderHook(
      ({ activeIndex }) =>
        useThemePickerNavigation({
          themes: mockThemes,
          activeIndex,
          onSelectIndex: handleSelect,
        }),
      { initialProps: { activeIndex: 0 } },
    );

    // Press 'c' -> should jump to next 'c' theme (catppuccin-mocha, index 1)
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "c" }));
    });
    expect(handleSelect).toHaveBeenCalledWith(1);

    // Update active index to 1 and press 'd' -> jumps to "dark" (index 2)
    rerender({ activeIndex: 1 });
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "d" }));
    });
    expect(handleSelect).toHaveBeenCalledWith(2);

    // Update active index to 2 and press 'd' -> jumps to "dracula" (index 3)
    rerender({ activeIndex: 2 });
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "d" }));
    });
    expect(handleSelect).toHaveBeenCalledWith(3);
  });

  it("triggers onConfirm on Enter and onCancel on Escape", () => {
    const handleConfirm = vi.fn();
    const handleCancel = vi.fn();

    renderHook(() =>
      useThemePickerNavigation({
        themes: mockThemes,
        activeIndex: 0,
        onSelectIndex: vi.fn(),
        onConfirm: handleConfirm,
        onCancel: handleCancel,
      }),
    );

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    });
    expect(handleConfirm).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(handleCancel).toHaveBeenCalledTimes(1);
  });

  it("paces held-key auto-repeat but never throttles deliberate taps", () => {
    const handleSelect = vi.fn();
    // Stub the clock the floor reads — a real sleep would tie this test to
    // machine speed and suite load instead of to the invariant itself.
    const now = vi.spyOn(performance, "now").mockReturnValue(1_000);

    renderHook(() =>
      useThemePickerNavigation({
        themes: mockThemes,
        activeIndex: 0,
        onSelectIndex: handleSelect,
      }),
    );

    const press = (repeat: boolean) =>
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowRight", repeat }),
        );
      });

    press(false);
    expect(handleSelect).toHaveBeenCalledTimes(1);

    // Two deliberate taps in the same tick are both honoured — the floor is
    // for OS auto-repeat, not for the user.
    press(false);
    expect(handleSelect).toHaveBeenCalledTimes(2);

    // Auto-repeat inside the floor is dropped...
    press(true);
    expect(handleSelect).toHaveBeenCalledTimes(2);

    // ...and honoured again once the floor has elapsed.
    now.mockReturnValue(1_000 + REPEAT_STEP_INTERVAL_MS);
    press(true);
    expect(handleSelect).toHaveBeenCalledTimes(3);

    now.mockRestore();
  });

  it("navigates with horizontal wheel gestures and ignores vertical scroll", () => {
    const handleSelect = vi.fn();
    renderHook(() =>
      useThemePickerNavigation({
        themes: mockThemes,
        activeIndex: 2,
        onSelectIndex: handleSelect,
      }),
    );

    // Vertical scrolling is ignored
    act(() => {
      window.dispatchEvent(new WheelEvent("wheel", { deltaX: 0, deltaY: 50 }));
    });
    expect(handleSelect).not.toHaveBeenCalled();

    // Horizontal step forward
    act(() => {
      window.dispatchEvent(new WheelEvent("wheel", { deltaX: 40, deltaY: 0 }));
    });
    expect(handleSelect).toHaveBeenCalledWith(3);

    // Paced: rapid inertia events inside cooldown floor are ignored
    act(() => {
      window.dispatchEvent(new WheelEvent("wheel", { deltaX: 40, deltaY: 0 }));
    });
    expect(handleSelect).toHaveBeenCalledTimes(1);
  });
});
