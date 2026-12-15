import { afterEach, describe, expect, it } from "vitest";
import type { DirectPortLike } from "@workspace/platform";
import {
  answerDirectRequest,
  type DirectCoreSurface,
} from "@workspace/platform/direct-wire";
import { attachDirectPort, sendDirectCommand } from "./directCommand";

class FakeSurface implements DirectCoreSurface {
  readonly coded: Array<[string, Record<string, unknown>]> = [];

  async invokeCoded(
    command: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    this.coded.push([command, args]);
    return { ok: true, value: { renamed: args.path } };
  }

  async invokeBinary(): Promise<Uint8Array> {
    return new Uint8Array();
  }

  async invokeBytesCoded(): Promise<unknown> {
    return { ok: true, value: null };
  }
}

class LoopbackPort implements DirectPortLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;

  constructor(private readonly surface: FakeSurface) {}

  postMessage(data: Uint8Array): void {
    void answerDirectRequest(data, this.surface).then((reply) =>
      this.onmessage?.({ data: reply }),
    );
  }

  start(): void {}
}

describe("folder-view directCommand", () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it("resolves a typed mutation result over the direct port", async () => {
    const surface = new FakeSurface();
    attachDirectPort(new LoopbackPort(surface));

    const result = await sendDirectCommand<{ renamed: string }>("rename_note", {
      path: "notes/a.md",
      new_name: "b",
    });

    expect(result).toEqual({ renamed: "notes/a.md" });
    expect(surface.coded).toEqual([
      ["rename_note", { path: "notes/a.md", new_name: "b" }],
    ]);
  });

  it("routes host commands through the preload bridge, never the port", async () => {
    const surface = new FakeSurface();
    attachDirectPort(new LoopbackPort(surface));
    const hostCalls: Array<[string, unknown]> = [];
    Object.defineProperty(globalThis, "window", {
      value: {
        basalt: {
          invoke: async (cmd: string, args?: Record<string, unknown>) => {
            hostCalls.push([cmd, args]);
            return { success: true };
          },
        },
        addEventListener: () => {},
        postMessage: () => {},
      },
      configurable: true,
      writable: true,
    });

    const result = await sendDirectCommand<{ success: boolean }>(
      "host_trash_paths",
      { paths: ["notes/a.md"] },
    );

    expect(result).toEqual({ success: true });
    expect(hostCalls).toEqual([
      ["host_trash_paths", { paths: ["notes/a.md"] }],
    ]);
    expect(surface.coded).toEqual([]);
  });
});
