import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { WindowControls, isMacPlatform } from "./WindowControls";

const mockWin = {
  minimize: vi.fn(),
  toggleMaximize: vi.fn(),
  close: vi.fn(),
  isMaximized: vi.fn().mockResolvedValue(false),
  onResized: vi.fn().mockResolvedValue(() => {}),
};

vi.mock("@workspace/platform", () => ({
  getCurrentWindow: () => mockWin,
}));

vi.mock("../shared/session/bootTransport", () => ({
  getSharedEndpoints: () => ({}),
}));

describe("WindowControls (app-shell)", () => {
  const originalUserAgent = navigator.userAgent;

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    document.documentElement.removeAttribute("data-platform");
    Object.defineProperty(navigator, "userAgent", {
      value: originalUserAgent,
      configurable: true,
    });
  });

  it("returns null on macOS (native traffic lights own the chrome)", () => {
    document.documentElement.setAttribute("data-platform", "macos");
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      configurable: true,
    });

    const { container } = render(<WindowControls />);
    expect(container.firstChild).toBeNull();
  });

  it("renders on Linux and wires the host window methods", () => {
    document.documentElement.setAttribute("data-platform", "linux");
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (X11; Linux x86_64)",
      configurable: true,
    });

    render(<WindowControls />);

    fireEvent.click(screen.getByRole("button", { name: "Minimize" }));
    fireEvent.click(screen.getByRole("button", { name: "Maximize" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(mockWin.minimize).toHaveBeenCalledTimes(1);
    expect(mockWin.toggleMaximize).toHaveBeenCalledTimes(1);
    expect(mockWin.close).toHaveBeenCalledTimes(1);
  });

  it("renders on Windows and wires host window methods", async () => {
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      configurable: true,
    });

    render(<WindowControls />);

    const minBtn = screen.getByRole("button", { name: "Minimize" });
    const maxBtn = screen.getByRole("button", { name: "Maximize" });
    const closeBtn = screen.getByRole("button", { name: "Close" });

    fireEvent.click(minBtn);
    expect(mockWin.minimize).toHaveBeenCalledTimes(1);

    fireEvent.click(maxBtn);
    expect(mockWin.toggleMaximize).toHaveBeenCalledTimes(1);

    fireEvent.click(closeBtn);
    expect(mockWin.close).toHaveBeenCalledTimes(1);
  });

  it("detects macOS platform correctly", () => {
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      configurable: true,
    });
    expect(isMacPlatform()).toBe(true);

    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      configurable: true,
    });
    document.documentElement.removeAttribute("data-platform");
    expect(isMacPlatform()).toBe(false);

    document.documentElement.setAttribute("data-platform", "macos");
    expect(isMacPlatform()).toBe(true);
    document.documentElement.removeAttribute("data-platform");
  });
});
