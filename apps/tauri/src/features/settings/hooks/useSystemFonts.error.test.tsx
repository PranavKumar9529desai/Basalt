import { renderHook, waitFor } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { describe, expect, it, vi } from "vitest";
import { useSystemFonts } from "./useSystemFonts";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("useSystemFonts discovery errors", () => {
  it("reports IPC failure without inventing a font list", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("font service unavailable"));

    const { result } = renderHook(() => useSystemFonts());

    await waitFor(() => expect(result.current.loadError).toBe(true));
    expect(result.current.fonts).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
