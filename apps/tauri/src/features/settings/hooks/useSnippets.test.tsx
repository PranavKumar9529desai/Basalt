import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useSnippets } from "./useSnippets";
import { invoke } from "@tauri-apps/api/core";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

describe("useSnippets", () => {
  it("fetches snippet list on mount", async () => {
    vi.mocked(invoke).mockResolvedValueOnce([
      { id: "cards.css", name: "cards", enabled: true, mtime: 123 },
    ]);

    const { result } = renderHook(() => useSnippets());

    await waitFor(() => {
      expect(result.current.snippets).toHaveLength(1);
    });

    expect(result.current.snippets[0]).toEqual({
      id: "cards.css",
      name: "cards",
      enabled: true,
      mtime: 123,
    });
  });

  it("toggles snippet state optimistically and calls set_snippet_enabled", async () => {
    vi.mocked(invoke).mockResolvedValueOnce([
      { id: "tables.css", name: "tables", enabled: false, mtime: 123 },
    ]);

    const { result } = renderHook(() => useSnippets());

    await waitFor(() => {
      expect(result.current.snippets).toHaveLength(1);
    });

    vi.mocked(invoke).mockResolvedValueOnce({
      compiledCss: ".table { padding: 4px; }",
      enabledSnippets: ["tables.css"],
    });

    await act(async () => {
      await result.current.toggleSnippet("tables.css", true);
    });

    expect(invoke).toHaveBeenCalledWith("set_snippet_enabled", {
      id: "tables.css",
      enabled: true,
    });
    expect(result.current.snippets[0].enabled).toBe(true);
  });
});
