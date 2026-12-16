import { renderHook, waitFor } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import { useSystemFonts } from "./useSystemFonts";
const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

describe("useSystemFonts", () => {
  beforeEach(() => {
    installViewServices({
      endpoints: { queries: mockQueries() },
    } as unknown as ViewServices);
  });


  it("shares one discovery request and exposes installed families", async () => {
    vi.mocked(hostCall).mockResolvedValue(["Inter", "JetBrains Mono"]);

    const first = renderHook(() => useSystemFonts());
    const second = renderHook(() => useSystemFonts());

    await waitFor(() => {
      expect(first.result.current.fonts).toEqual(["Inter", "JetBrains Mono"]);
      expect(second.result.current.fonts).toEqual(["Inter", "JetBrains Mono"]);
    });
    expect(first.result.current.loadError).toBe(false);
    expect(hostCall).toHaveBeenCalledTimes(1);
  });
});
