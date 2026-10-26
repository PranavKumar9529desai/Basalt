import { describe, expect, it } from "vitest";
import { formatHotkey } from "../src/formatter";

describe("formatHotkey", () => {
  it("formats hotkeys into macOS glyphs", () => {
    expect(formatHotkey("CmdOrCtrl+Shift+P", true)).toBe("⇧⌘P");
    expect(formatHotkey("CmdOrCtrl+B", true)).toBe("⌘B");
    expect(formatHotkey("Ctrl+Alt+S", true)).toBe("⌃⌥S");
    expect(formatHotkey("CmdOrCtrl++", true)).toBe("⌘+");
    expect(formatHotkey("Enter", true)).toBe("↵");
    expect(formatHotkey("Escape", true)).toBe("Esc");
  });

  it("formats hotkeys into Windows/Linux readable strings", () => {
    expect(formatHotkey("CmdOrCtrl+Shift+P", false)).toBe("Ctrl+Shift+P");
    expect(formatHotkey("CmdOrCtrl+B", false)).toBe("Ctrl+B");
    expect(formatHotkey("Ctrl+Alt+S", false)).toBe("Ctrl+Alt+S");
    expect(formatHotkey("CmdOrCtrl++", false)).toBe("Ctrl++");
    expect(formatHotkey("Enter", false)).toBe("Enter");
  });
});
