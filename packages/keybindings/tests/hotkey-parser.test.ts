import { describe, expect, it } from "vitest";
import { parseHotkey } from "../src/hotkey-parser";

describe("parseHotkey", () => {
  it("parses hotkeys with '+' as the key itself (e.g. Zoom In)", () => {
    const zoomInMod = parseHotkey("CmdOrCtrl++", false);
    expect(zoomInMod.key).toBe("+");
    expect(zoomInMod.ctrl).toBe(true);

    const zoomInCtrl = parseHotkey("Ctrl++", false);
    expect(zoomInCtrl.key).toBe("+");
    expect(zoomInCtrl.ctrl).toBe(true);
  });

  it("handles platform-specific Mod/CmdOrCtrl expansion", () => {
    const mac = parseHotkey("Mod+P", true);
    expect(mac.meta).toBe(true);
    expect(mac.ctrl).toBe(false);
    expect(mac.key).toBe("p");

    const win = parseHotkey("Mod+P", false);
    expect(win.ctrl).toBe(true);
    expect(win.meta).toBe(false);
    expect(win.key).toBe("p");
  });

  it("strictly distinguishes Ctrl from Cmd/Meta on macOS", () => {
    const macCtrl = parseHotkey("Ctrl+N", true);
    expect(macCtrl.ctrl).toBe(true);
    expect(macCtrl.meta).toBe(false);

    const macCmd = parseHotkey("Cmd+N", true);
    expect(macCmd.meta).toBe(true);
    expect(macCmd.ctrl).toBe(false);
  });

  it("parses all modifier combinations correctly", () => {
    const parsed = parseHotkey("Ctrl+Alt+Shift+B", false);
    expect(parsed.ctrl).toBe(true);
    expect(parsed.alt).toBe(true);
    expect(parsed.shift).toBe(true);
    expect(parsed.meta).toBe(false);
    expect(parsed.key).toBe("b");
  });
});
