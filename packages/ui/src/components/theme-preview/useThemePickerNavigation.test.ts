import { afterEach, describe, expect, it, vi } from "vitest";
import type { ThemeMeta } from "@workspace/theme/manifest";
import {
  createThemePickerNavigation,
  REPEAT_STEP_INTERVAL_MS,
  type ThemePickerNavigationHandle,
} from "./useThemePickerNavigation.native";

const mockThemes: ThemeMeta[] = [
  { id: "catppuccin-latte", label: "Catppuccin Latte", mode: "light" },
  { id: "catppuccin-mocha", label: "Catppuccin Mocha", mode: "dark" },
  { id: "dark", label: "Dark", mode: "dark" },
  { id: "ristretto", label: "Dracula", mode: "dark" },
  { id: "light", label: "Light", mode: "light" },
  { id: "solarized-dark", label: "Solarized Dark", mode: "dark" },
];

describe("createThemePickerNavigation", () => {
  const handles: ThemePickerNavigationHandle[] = [];
  const mountNav = (
    options: Parameters<typeof createThemePickerNavigation>[0],
  ): ThemePickerNavigationHandle => {
    const handle = createThemePickerNavigation(options);
    handles.push(handle);
    return handle;
  };

  afterEach(() => {
    while (handles.length > 0) handles.pop()?.destroy();
  });

  it("navigates with ArrowRight and ArrowLeft", () => {
    const selected: number[] = [];
    mountNav({
      themes: mockThemes,
      activeIndex: 2, // "dark"
      onSelectIndex: (index) => selected.push(index),
    });

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    expect(selected.at(-1)).toBe(3); // "Dracula" label (id: ristretto)

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" }));
    expect(selected.at(-1)).toBe(1); // "catppuccin-mocha"
  });

  it("jumps to theme by first letter and cycles duplicates", () => {
    const selected: number[] = [];
    const nav = mountNav({
      themes: mockThemes,
      activeIndex: 0,
      onSelectIndex: (index) => selected.push(index),
    });

    // Press 'c' -> should jump to next 'c' theme (catppuccin-mocha, index 1)
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "c" }));
    expect(selected.at(-1)).toBe(1);

    // Update active index to 1 and press 'd' -> jumps to "dark" (index 2)
    nav.update({ activeIndex: 1 });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "d" }));
    expect(selected.at(-1)).toBe(2);

    // Update active index to 2 and press 'd' -> jumps to the "Dracula" label (index 3)
    nav.update({ activeIndex: 2 });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "d" }));
    expect(selected.at(-1)).toBe(3);
  });

  it("triggers onConfirm on Enter and onCancel on Escape", () => {
    let confirmed = 0;
    let cancelled = 0;

    mountNav({
      themes: mockThemes,
      activeIndex: 0,
      onSelectIndex: () => {},
      onConfirm: () => {
        confirmed += 1;
      },
      onCancel: () => {
        cancelled += 1;
      },
    });

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(confirmed).toBe(1);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(cancelled).toBe(1);
  });

  it("paces held-key auto-repeat but never throttles deliberate taps", () => {
    const selected: number[] = [];
    // Stub the clock the floor reads — a real sleep would tie this test to
    // machine speed and suite load instead of to the invariant itself.
    const now = vi.spyOn(performance, "now").mockReturnValue(1_000);

    mountNav({
      themes: mockThemes,
      activeIndex: 0,
      onSelectIndex: (index) => selected.push(index),
    });

    const press = (repeat: boolean) => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", repeat }),
      );
    };

    press(false);
    expect(selected).toHaveLength(1);

    // Two deliberate taps in the same tick are both honoured — the floor is
    // for OS auto-repeat, not for the user.
    press(false);
    expect(selected).toHaveLength(2);

    // Auto-repeat inside the floor is dropped...
    press(true);
    expect(selected).toHaveLength(2);

    // ...and honoured again once the floor has elapsed.
    now.mockReturnValue(1_000 + REPEAT_STEP_INTERVAL_MS);
    press(true);
    expect(selected).toHaveLength(3);

    now.mockRestore();
  });
});
