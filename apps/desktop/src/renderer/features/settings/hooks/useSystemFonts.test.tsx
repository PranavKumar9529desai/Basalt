import { renderHook, waitFor } from "@testing-library/react";
import { invoke } from "@workspace/platform";
import { describe, expect, it, vi } from "vitest";
import { useSystemFonts } from "./useSystemFonts";

vi.mock("@workspace/platform", () => ({ invoke: vi.fn() }));

describe("useSystemFonts", () => {
  it("shares one discovery request and exposes installed families", async () => {
    vi.mocked(invoke).mockResolvedValue(["Inter", "JetBrains Mono"]);

    const first = renderHook(() => useSystemFonts());
    const second = renderHook(() => useSystemFonts());

    await waitFor(() => {
      expect(first.result.current.fonts).toEqual(["Inter", "JetBrains Mono"]);
      expect(second.result.current.fonts).toEqual(["Inter", "JetBrains Mono"]);
    });
    expect(first.result.current.loadError).toBe(false);
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
